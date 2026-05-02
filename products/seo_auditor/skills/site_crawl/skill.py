"""
products/seo-auditor — site-crawl skill.

Phase 0 Slice 0b: BFS crawl bounded to the start URL's host. One row per page
lands in <ext_schema>.pages, linked to a single <ext_schema>.audits row.

Phase 1 Slice 1b: migrated off rova_agent.db direct imports. DB access flows
through system.db helpers; the schema is interpolated from PRODUCT.ext_schema
via the `{schema}` placeholder.
"""

from __future__ import annotations

import re
from collections import deque
from typing import Any
from urllib.parse import urldefrag, urlparse

import structlog
from bs4 import BeautifulSoup
from crawl4ai import AsyncWebCrawler, BrowserConfig, CacheMode, CrawlerRunConfig

from products.seo_auditor.product import PRODUCT
from system.db import acquire, fetchval
from system.ui import UISurface

logger = structlog.get_logger(__name__)


# How often (in pages crawled) to push a KPI update. Smaller numbers
# give snappier dashboards but multiply ui_set_data writes; 1 keeps
# Slice 2f's demo dashboard responsive on small max_pages and is
# cheap (one in-tx UPDATE per page).
_KPI_FLUSH_EVERY = 1


def _normalize(url: str) -> str:
    """Strip fragments and trailing slashes for de-dup."""
    no_frag, _ = urldefrag(url)
    if no_frag.endswith("/") and len(urlparse(no_frag).path) > 1:
        no_frag = no_frag[:-1]
    return no_frag


def _same_host(a: str, b: str) -> bool:
    return urlparse(a).netloc.lower() == urlparse(b).netloc.lower()


def _extract_meta(html: str) -> tuple[str | None, str | None, str | None]:
    """Pull (title, meta_description, first_h1) from raw HTML."""
    if not html:
        return None, None, None
    soup = BeautifulSoup(html, "html.parser")
    title = soup.title.string.strip() if soup.title and soup.title.string else None
    meta_desc = None
    md_tag = soup.find("meta", attrs={"name": re.compile(r"^description$", re.I)})
    if md_tag and md_tag.get("content"):
        meta_desc = md_tag["content"].strip()
    h1_tag = soup.find("h1")
    h1 = h1_tag.get_text(strip=True) if h1_tag else None
    return title, meta_desc, h1


def _word_count(markdown: str | None) -> int:
    if not markdown:
        return 0
    return len(re.findall(r"\w+", markdown))


async def run(inputs: dict[str, Any]) -> dict[str, Any]:
    """
    Args:
      inputs.start_url:  origin URL (required)
      inputs.max_pages:  hard cap on pages fetched (default 10, max 200)
      inputs.user_id:    REQUIRED — public.profiles.id of the caller.
                         Slice 2b removed the dev-user fallback; runs
                         without a user_id are rejected.
      inputs.audit_id:   optional. When supplied (HITL re-dispatch path
                         from /api/audits/run), reuse the existing
                         audits row and re-set status=running rather
                         than INSERTing a fresh one. Keeps re-dispatch
                         idempotent.
      inputs.goal_id:    optional. When supplied along with the surface
                         seed, mid-run KPI updates land on
                         `public.ui_surface` for (user_id, goal_id).
      inputs.thread_id:  optional. When supplied, the final completion
                         emit is paired with a chat_message in one tx
                         (`system.chat.post_agent_message` via
                         `chat_message_kwargs`).
      inputs.run_id:     optional public.agent_runs.id; threaded into
                         ui_surface_event.run_id so the realtime
                         payload links back to the run.

    Returns:
      {"audit_id": str, "pages_crawled": int}
    """
    start_url = inputs["start_url"]
    user_id = inputs.get("user_id")
    if not user_id:
        raise ValueError(
            "site-crawl requires inputs.user_id (multi-tenant; "
            "no dev-user fallback after Slice 2b)."
        )
    max_pages = int(inputs.get("max_pages", 10))
    if max_pages < 1:
        max_pages = 1
    if max_pages > 200:
        max_pages = 200

    # Slice 2f: re-dispatch path passes audit_id from /api/audits/run.
    # Reuse the row instead of INSERTing — otherwise HITL re-dispatch
    # would create a parallel audits row + duplicate findings/plan
    # downstream.
    audit_id_in: str | None = inputs.get("audit_id")
    goal_id: str | None = inputs.get("goal_id")
    thread_id: str | None = inputs.get("thread_id")
    agent_run_id: str | None = inputs.get("run_id")
    ask_max_pages: bool = bool(inputs.get("ask_max_pages", False))

    # Slice 2f HITL gate. When the dispatch route can't infer max_pages
    # (e.g. user typed only "audit https://example.com" with no count),
    # /api/audits/run sets ask_max_pages=True. Site_crawl materialises
    # the surface, patches in a Form for the user to pick, flips the
    # agent_run to awaiting_human, and returns early. The chat-message
    # route detects the user's HITL response and re-dispatches with
    # max_pages set + ask_max_pages=False + the existing audit_id —
    # this time the skill takes the resume path and crawls.
    if ask_max_pages and goal_id and thread_id:
        await _emit_max_pages_form(
            user_id=user_id,
            goal_id=goal_id,
            thread_id=thread_id,
            run_id=agent_run_id,
            start_url=start_url,
        )
        if agent_run_id:
            await _mark_run_awaiting_human(
                run_id=agent_run_id,
                wait_ref="hitl:max_pages",
            )
        logger.info(
            "site_crawl.hitl_emitted",
            run_id=agent_run_id,
            goal_id=goal_id,
            thread_id=thread_id,
            start_url=start_url,
        )
        return {
            "audit_id": "",
            "pages_crawled": 0,
            "status": "awaiting_human",
            "wait_reason": "hitl:max_pages",
        }

    if audit_id_in:
        audit_id = audit_id_in
        async with acquire(PRODUCT) as conn:
            await conn.execute(
                f"""
                UPDATE {PRODUCT.ext_schema}.audits
                   SET status = 'running',
                       max_pages = $2,
                       error = NULL,
                       completed_at = NULL
                 WHERE id = $1::uuid
                """,
                audit_id,
                max_pages,
            )
        logger.info(
            "site_crawl.audit_resumed",
            audit_id=str(audit_id),
            start_url=start_url,
            max_pages=max_pages,
        )
    else:
        # First-time path. Open a new audit row.
        audit_id = await fetchval(
            PRODUCT,
            """
            INSERT INTO {schema}.audits (start_url, max_pages, status, user_id)
            VALUES ($1, $2, 'running', $3::uuid)
            RETURNING id
            """,
            start_url,
            max_pages,
            user_id,
        )
        logger.info(
            "site_crawl.audit_opened",
            audit_id=str(audit_id),
            start_url=start_url,
        )

    # If a goal_id was passed, materialise the surface up-front so
    # mid-run KPI updates have something to write into. ``starter`` is
    # only used on first creation; subsequent re-dispatches see the
    # existing row.
    surface: UISurface | None = None
    if goal_id and user_id:
        from system.starters import load_starter

        try:
            surface = await UISurface.get_or_create(
                user_id=user_id,
                goal_id=goal_id,
                product=PRODUCT.slug,
                starter=load_starter(PRODUCT.slug),
            )
        except Exception as exc:  # noqa: BLE001
            # Surface init failures are non-fatal — the crawl still
            # writes audits/pages. Log and continue without surface.
            logger.warning(
                "site_crawl.ui_surface_init_failed",
                error=str(exc),
                user_id=user_id,
                goal_id=goal_id,
            )
            surface = None
        else:
            # If a stale Form (HITL max_pages prompt) is in the spec
            # from the prior turn, patch it out before kicking off
            # the crawl. Skill is the single writer for this surface
            # in v1, so doing the cleanup at start is race-free.
            await _maybe_patch_out_max_pages_form(surface, agent_run_id)

    pages_crawled = 0
    error: str | None = None

    browser_cfg = BrowserConfig(headless=True, verbose=False)
    run_cfg = CrawlerRunConfig(
        cache_mode=CacheMode.BYPASS,
        page_timeout=30_000,  # ms
        word_count_threshold=10,
    )

    seen: set[str] = set()
    queue: deque[str] = deque([_normalize(start_url)])
    seen.add(_normalize(start_url))

    try:
        async with AsyncWebCrawler(config=browser_cfg) as crawler:
            while queue and pages_crawled < max_pages:
                url = queue.popleft()
                try:
                    result = await crawler.arun(url=url, config=run_cfg)
                except Exception as exc:  # noqa: BLE001
                    logger.warning("site_crawl.fetch_failed", url=url, error=str(exc))
                    continue

                if not getattr(result, "success", False):
                    logger.warning(
                        "site_crawl.unsuccessful",
                        url=url,
                        error=getattr(result, "error_message", None),
                    )
                    continue

                html = getattr(result, "cleaned_html", None) or getattr(result, "html", "") or ""
                title, meta_desc, h1 = _extract_meta(html)

                # markdown: 0.7.x exposes a .markdown property; fall back gracefully.
                md_obj = getattr(result, "markdown", None)
                if md_obj is None:
                    markdown_text = ""
                elif isinstance(md_obj, str):
                    markdown_text = md_obj
                else:
                    # MarkdownGenerationResult-like object
                    markdown_text = (
                        getattr(md_obj, "raw_markdown", None)
                        or getattr(md_obj, "fit_markdown", None)
                        or str(md_obj)
                    )

                async with acquire(PRODUCT) as conn:
                    await conn.execute(
                        f"""
                        INSERT INTO {PRODUCT.ext_schema}.pages
                          (audit_id, url, status_code, title, meta_description,
                           h1, word_count, markdown)
                        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                        """,
                        audit_id,
                        url,
                        getattr(result, "status_code", None),
                        title,
                        meta_desc,
                        h1,
                        _word_count(markdown_text),
                        markdown_text,
                    )
                pages_crawled += 1
                logger.info(
                    "site_crawl.page_stored",
                    audit_id=str(audit_id),
                    url=url,
                    status=getattr(result, "status_code", None),
                    title=title,
                    pages_so_far=pages_crawled,
                )

                # Mid-run KPI flush. Bound to _KPI_FLUSH_EVERY so big
                # crawls don't blow up ui_surface_event with one row per
                # page; dashboards animate KPI updates regardless.
                if surface is not None and (pages_crawled % _KPI_FLUSH_EVERY == 0):
                    try:
                        await surface.set_data(
                            run_id=agent_run_id,
                            data={
                                **surface.current_spec.get("data", {}),
                                "pages_crawled": pages_crawled,
                                "max_pages": max_pages,
                            },
                        )
                    except Exception as exc:  # noqa: BLE001
                        logger.warning(
                            "site_crawl.set_data_failed",
                            error=str(exc),
                            audit_id=str(audit_id),
                            pages_so_far=pages_crawled,
                        )

                # Enqueue same-host internal links.
                links = getattr(result, "links", None) or {}
                internal = links.get("internal", []) if isinstance(links, dict) else []
                for link in internal:
                    href = link.get("href") if isinstance(link, dict) else str(link)
                    if not href:
                        continue
                    norm = _normalize(href)
                    if not norm.startswith(("http://", "https://")):
                        continue
                    if not _same_host(norm, start_url):
                        continue
                    if norm in seen:
                        continue
                    seen.add(norm)
                    queue.append(norm)

        async with acquire(PRODUCT) as conn:
            await conn.execute(
                f"""
                UPDATE {PRODUCT.ext_schema}.audits
                   SET status = 'done', completed_at = now()
                 WHERE id = $1
                """,
                audit_id,
            )
    except Exception as exc:  # noqa: BLE001
        error = str(exc)
        logger.exception("site_crawl.failed", audit_id=str(audit_id))
        async with acquire(PRODUCT) as conn:
            await conn.execute(
                f"""
                UPDATE {PRODUCT.ext_schema}.audits
                   SET status = 'failed', completed_at = now(), error = $2
                 WHERE id = $1
                """,
                audit_id,
                error,
            )
        raise

    # End-of-crawl emit: add a "crawl complete" Status pill into the
    # surface root + final KPI snapshot. Chat ack is paired with the
    # patch in one tx so the chat rail and surface stay in lockstep
    # (see system.ui:_persist_mutation chat_message_kwargs).
    if surface is not None:
        try:
            await _emit_crawl_complete(
                surface=surface,
                run_id=agent_run_id,
                thread_id=thread_id,
                pages_crawled=pages_crawled,
                max_pages=max_pages,
                start_url=start_url,
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "site_crawl.complete_emit_failed",
                error=str(exc),
                audit_id=str(audit_id),
            )

    return {"audit_id": str(audit_id), "pages_crawled": pages_crawled}


_STATUS_CRAWL_DONE_ID = "a-status-crawl"
_FORM_MAX_PAGES_ID = "a-form-max-pages"


async def _emit_crawl_complete(
    *,
    surface: UISurface,
    run_id: str | None,
    thread_id: str | None,
    pages_crawled: int,
    max_pages: int,
    start_url: str,
) -> None:
    """Add a 'crawl complete' Status pill to the surface root + ack chat.

    Idempotent: if the Status pill already exists (re-dispatch landed
    twice for any reason), skip the patch.
    """
    spec = surface.current_spec
    if _STATUS_CRAWL_DONE_ID in spec.get("components", {}):
        # Re-dispatch / second pass — KPI update only, no double-add.
        await surface.set_data(
            run_id=run_id,
            data={
                **spec.get("data", {}),
                "pages_crawled": pages_crawled,
                "max_pages": max_pages,
            },
        )
        return
    ops = [
        {
            "op": "add",
            "path": f"/components/{_STATUS_CRAWL_DONE_ID}",
            "value": {
                "type": "Status",
                "props": {
                    "label": f"Crawl complete: {pages_crawled} pages",
                    "kind": "success",
                },
            },
        },
        {
            "op": "add",
            "path": "/components/a-root/props/children/-",
            "value": _STATUS_CRAWL_DONE_ID,
        },
        # Update KPI counts inline (set_data would also work but a
        # single patch keeps the event log tighter).
        {
            "op": "replace",
            "path": "/data",
            "value": {
                **spec.get("data", {}),
                "pages_crawled": pages_crawled,
                "max_pages": max_pages,
            },
        },
    ]
    chat_kwargs: dict[str, Any] | None = None
    if thread_id:
        chat_kwargs = {
            "thread_id": thread_id,
            "content": (
                f"Crawled {pages_crawled} pages from {start_url}. "
                "Running on-page audit next."
            ),
            "run_id": run_id,
        }
    await surface.patch(
        run_id=run_id,
        ops=ops,
        chat_message_kwargs=chat_kwargs,
    )


async def _maybe_patch_out_max_pages_form(
    surface: UISurface,
    run_id: str | None,
) -> None:
    """If a HITL Form for max_pages clarification is still in the spec,
    remove it before kicking off the crawl. Skill is the single writer
    in v1 — race-free.

    Also clears `data.awaiting` so the renderer + telemetry don't
    keep showing 'awaiting max_pages' after the user has answered.
    """
    spec = surface.current_spec
    components: dict[str, Any] = spec.get("components", {})
    has_form = _FORM_MAX_PAGES_ID in components
    has_awaiting = "awaiting" in spec.get("data", {})
    if not has_form and not has_awaiting:
        return
    ops: list[dict[str, Any]] = []
    if has_form:
        root_children = (
            components.get("a-root", {})
            .get("props", {})
            .get("children", [])
        )
        if _FORM_MAX_PAGES_ID in root_children:
            idx = root_children.index(_FORM_MAX_PAGES_ID)
            ops.append(
                {
                    "op": "remove",
                    "path": f"/components/a-root/props/children/{idx}",
                }
            )
        ops.append(
            {"op": "remove", "path": f"/components/{_FORM_MAX_PAGES_ID}"}
        )
    if has_awaiting:
        next_data = {
            k: v for k, v in spec.get("data", {}).items() if k != "awaiting"
        }
        ops.append({"op": "replace", "path": "/data", "value": next_data})
    try:
        await surface.patch(run_id=run_id, ops=ops)
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "site_crawl.form_cleanup_failed",
            error=str(exc),
        )


# ── HITL primitive A: max_pages clarification (Slice 2f commit 3) ────────────


# JSON Schema for the Form. Three-option enum ([5, 25, 100]) so the
# user can pick scale without typing — picker UX in @rjsf/core. Default
# is 25 which is the sweet spot for a small-site audit demo.
_MAX_PAGES_FORM_SCHEMA: dict[str, Any] = {
    "title": "How many pages should I audit?",
    "type": "object",
    "required": ["max_pages"],
    "properties": {
        "max_pages": {
            "title": "Pages to audit",
            "type": "integer",
            "enum": [5, 25, 100],
            "default": 25,
        }
    },
}

_MAX_PAGES_FORM_PROMPT = "max-pages-update"


async def _emit_max_pages_form(
    *,
    user_id: str,
    goal_id: str,
    thread_id: str,
    run_id: str | None,
    start_url: str,
) -> None:
    """Patch a Form into the surface asking the user to pick max_pages.

    Submit posts an agent_message ActionRef carrying ``max-pages-update``
    as the prompt prefix; the page-level onAction handler in
    /g/[goal_id]/page.tsx repackages this into a chat POST with
    ``tool_call: {name: 'hitl_response', args: {form: 'max_pages_update', value: <formData>}}``
    so the chat-message API route can detect the HITL submit and
    re-dispatch /api/audits/run with max_pages set.

    Paired with a chat message ("How many pages should I audit?") so
    the user sees both the form and the question; one DB tx via
    chat_message_kwargs.
    """
    from system.starters import load_starter

    surface = await UISurface.get_or_create(
        user_id=user_id,
        goal_id=goal_id,
        product=PRODUCT.slug,
        starter=load_starter(PRODUCT.slug),
    )
    spec = surface.current_spec
    components = spec.get("components", {})
    if _FORM_MAX_PAGES_ID in components:
        # Form already pending. Just refresh chat ack so the user sees
        # the question again (idempotent re-emit on duplicate dispatch).
        await surface.set_data(
            run_id=run_id,
            data=spec.get("data", {}),
            chat_message_kwargs={
                "thread_id": thread_id,
                "content": (
                    f"How many pages should I audit on {start_url}? "
                    "Pick 5, 25, or 100 in the form on the left."
                ),
                "run_id": run_id,
            },
        )
        return
    ops = [
        {
            "op": "add",
            "path": f"/components/{_FORM_MAX_PAGES_ID}",
            "value": {
                "type": "Form",
                "props": {
                    "schema": _MAX_PAGES_FORM_SCHEMA,
                    "submit": {
                        "kind": "agent_message",
                        "prompt": _MAX_PAGES_FORM_PROMPT,
                    },
                },
            },
        },
        {
            "op": "add",
            "path": "/components/a-root/props/children/-",
            "value": _FORM_MAX_PAGES_ID,
        },
        # Stamp the start_url into data so the chat-message route can
        # read it on the HITL response (we don't want to round-trip
        # through agent_runs.state — the surface IS the durable
        # context for this prompt).
        {
            "op": "replace",
            "path": "/data",
            "value": {
                **spec.get("data", {}),
                "start_url": start_url,
                "awaiting": "max_pages",
            },
        },
    ]
    await surface.patch(
        run_id=run_id,
        ops=ops,
        chat_message_kwargs={
            "thread_id": thread_id,
            "content": (
                f"How many pages should I audit on {start_url}? "
                "Pick 5, 25, or 100 in the form on the left."
            ),
            "run_id": run_id,
        },
    )


async def _mark_run_awaiting_human(*, run_id: str, wait_ref: str) -> None:
    """Flip agent_runs.status to 'awaiting_human' with a wait_ref
    carrying the HITL kind. The chat-message API route uses this to
    locate the resumable run when the user submits the Form.

    Uses the already-existing 'awaiting_human' enum value (migration
    001 baseline; do NOT use 'awaiting_input' — not in the enum)."""
    from system.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE public.agent_runs
               SET status = 'awaiting_human'::agent_run_status,
                   wait_ref = $2,
                   updated_at = now()
             WHERE id = $1::uuid
            """,
            run_id,
            wait_ref,
        )
