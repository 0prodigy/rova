"""
products/seo-auditor — on-page-audit skill.

Phase 0 Slice 0c: per-page LLM analysis. For each page in an audit, ask the
LiteLLM proxy (rova-exec role -> gpt-4o-mini) for 3-8 structured findings,
parse with Pydantic, persist to <ext_schema>.findings.

Phase 1 Slice 1b: migrated off rova_agent.{db,llm} direct imports. DB and
LLM access flow through system.{db,llm}; the schema is interpolated from
PRODUCT.ext_schema via the `{schema}` placeholder.
"""

from __future__ import annotations

import json
import uuid
from typing import Any, Literal

import structlog
from pydantic import BaseModel, Field, ValidationError

from products.seo_auditor.product import PRODUCT
from system.db import acquire, query
from system.llm import llm_chat
from system.ui import UISurface

logger = structlog.get_logger(__name__)


# Slice 2f: how a finding's severity ladder maps onto the Status
# component's enum. Status accepts only success|warning|error|info|pending,
# so 'critical' and 'high' both surface as 'error', medium as 'warning',
# low/info as 'info'. Architect plan §2c capped this enum on purpose.
_SEVERITY_TO_STATUS_KIND: dict[str, str] = {
    "critical": "error",
    "high": "error",
    "medium": "warning",
    "low": "info",
    "info": "info",
}

_FINDINGS_SECTION_ID = "a-findings-section"
_FINDINGS_HEADING_ID = "a-findings-heading"

# Hard cap on findings rendered inline as Cards. The catalog limits the
# whole spec to ≤25 components (system.component_schema.MAX_COMPONENTS);
# starter ships 6, leaves ~17 free; subtract heading/section/status pill
# slack. Spillover lands in `data.findings_overflow` for downstream
# Table rendering when the dashboard supports it.
_MAX_INLINE_FINDING_CARDS = 12


# ── Pydantic schema for the LLM response ─────────────────────────────────────

FindingCategory = Literal[
    "title",
    "meta_description",
    "headings",
    "content_depth",
    "internal_links",
    "keywords",
    "schema_markup",
]
FindingSeverity = Literal["critical", "high", "medium", "low", "info"]


class Finding(BaseModel):
    category: FindingCategory
    severity: FindingSeverity
    finding: str = Field(min_length=1)
    recommendation: str = Field(min_length=1)


class PageAudit(BaseModel):
    findings: list[Finding]


class PageAuditParseError(RuntimeError):
    """Raised when the LLM repeatedly returns un-parseable structured output for a page."""


# ── Synthetic identity for the host-side runner ──────────────────────────────
# llm_chat requires run_id + user_id headers (Langfuse trace + cost cap). Phase
# 0 runs from a CLI without auth, so we use a constant nil UUID for user_id (no
# row in user_llm_keys -> BYOK fall-through to the LiteLLM proxy) and a fresh
# UUIDv4 per skill invocation for run_id.
_NIL_UUID = "00000000-0000-0000-0000-000000000000"


# ── Prompt construction ──────────────────────────────────────────────────────

_SYSTEM_PROMPT = (
    "You are a senior SEO auditor. Analyse the supplied web page for on-page "
    "SEO issues. For each issue you find, output a finding with category, "
    "severity, a one-sentence finding description, and a one-sentence "
    "recommendation. Output JSON only. The categories you may use are: "
    "title, meta_description, headings, content_depth, internal_links, "
    "keywords, schema_markup. Severities are: critical, high, medium, low, "
    "info. Aim for 3 to 8 findings per page covering the most important "
    "issues. Do not fabricate problems that are not present."
)


def _user_prompt(page: dict[str, Any]) -> str:
    md = (page.get("markdown") or "")[:2000]
    return (
        "Return JSON of shape {\"findings\": [{\"category\": ..., "
        "\"severity\": ..., \"finding\": ..., \"recommendation\": ...}, ...]}. "
        "JSON only.\n\n"
        f"Page URL: {page.get('url')}\n"
        f"Title: {page.get('title') or '(none)'}\n"
        f"Meta description: {page.get('meta_description') or '(none)'}\n"
        f"H1: {page.get('h1') or '(none)'}\n"
        f"Word count: {page.get('word_count') or 0}\n"
        f"First 2000 chars of body markdown:\n---\n{md}\n---"
    )


async def _audit_one_page(
    *,
    page: dict[str, Any],
    run_id: str,
    model_role: str,
) -> PageAudit:
    """Call the LLM for one page; one retry on parse failure; raise on third strike."""
    messages = [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {"role": "user", "content": _user_prompt(page)},
    ]

    last_err: Exception | None = None
    raw = ""
    for attempt in (1, 2, 3):
        raw = await llm_chat(
            PRODUCT,
            run_id=run_id,
            user_id=_NIL_UUID,
            role=model_role,
            messages=messages,
            max_tokens=1024,
            temperature=0.3,
            response_format={"type": "json_object"},
        )
        try:
            data = json.loads(raw)
            audit = PageAudit.model_validate(data)
        except (json.JSONDecodeError, ValidationError) as exc:
            last_err = exc
            logger.warning(
                "on_page_audit.parse_failed",
                page_url=page.get("url"),
                attempt=attempt,
                err=str(exc)[:300],
                raw_head=raw[:200],
            )
            continue
        return audit

    raise PageAuditParseError(
        f"Failed to parse on-page-audit JSON for {page.get('url')!r} after 3 attempts: {last_err}"
    )


# ── Skill entrypoint ─────────────────────────────────────────────────────────

async def run(inputs: dict[str, Any]) -> dict[str, Any]:
    """
    Args:
      inputs.audit_id:    <ext_schema>.audits.id (required)
      inputs.model_role:  LiteLLM role group (default 'rova-exec')
      inputs.user_id:     optional. Required to materialise the UISurface
                          for mid-run finding emissions; omit for the
                          legacy CLI path.
      inputs.goal_id:     optional. When supplied along with user_id,
                          findings are appended as Cards in the surface
                          for (user_id, goal_id) and KPI counts update
                          via set_data.
      inputs.thread_id:   optional. Reserved — site_crawl pairs the
                          completion ack with chat; on_page_audit's
                          per-finding emissions are spec-only (no chat
                          spam per finding).
      inputs.run_id:      optional public.agent_runs.id; threaded into
                          ui_surface_event.run_id for Realtime payload
                          attribution.

    Returns:
      {"audit_id": str, "findings_count": int, "pages_analyzed": int}
    """
    audit_id = inputs["audit_id"]
    model_role = inputs.get("model_role", "rova-exec")
    run_id = str(uuid.uuid4())

    # Slice 2f: optional surface emission. Quietly disabled on legacy
    # CLI runs without (user_id, goal_id).
    user_id_in: str | None = inputs.get("user_id")
    goal_id: str | None = inputs.get("goal_id")
    agent_run_id: str | None = inputs.get("run_id")
    surface: UISurface | None = None
    if user_id_in and goal_id:
        try:
            surface = await UISurface.get_or_create(
                user_id=user_id_in,
                goal_id=goal_id,
                product=PRODUCT.slug,
                starter=None,  # Existing surface from site_crawl reused.
            )
            await _ensure_findings_section(surface, agent_run_id)
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "on_page_audit.ui_surface_init_failed",
                error=str(exc),
                user_id=user_id_in,
                goal_id=goal_id,
            )
            surface = None

    page_rows = await query(
        PRODUCT,
        """
        SELECT id, url, title, meta_description, h1, word_count, markdown
          FROM {schema}.pages
         WHERE audit_id = $1::uuid
         ORDER BY fetched_at
        """,
        audit_id,
    )

    if not page_rows:
        logger.warning("on_page_audit.no_pages", audit_id=audit_id)
        return {"audit_id": audit_id, "findings_count": 0, "pages_analyzed": 0}

    logger.info(
        "on_page_audit.starting",
        audit_id=audit_id,
        run_id=run_id,
        model_role=model_role,
        page_count=len(page_rows),
    )

    findings_total = 0
    pages_analyzed = 0

    for page_row in page_rows:
        page = dict(page_row)
        try:
            audit = await _audit_one_page(
                page=page,
                run_id=run_id,
                model_role=model_role,
            )
        except PageAuditParseError:
            # Stuck-loop guard: surface, do not swallow.
            logger.exception(
                "on_page_audit.stuck_loop",
                audit_id=audit_id,
                page_id=str(page["id"]),
                page_url=page["url"],
            )
            raise

        inserted_finding_rows: list[dict[str, Any]] = []
        async with acquire(PRODUCT) as conn:
            async with conn.transaction():
                for f in audit.findings:
                    new_id = await conn.fetchval(
                        f"""
                        INSERT INTO {PRODUCT.ext_schema}.findings
                          (audit_id, page_id, category, severity, finding, recommendation)
                        VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6)
                        RETURNING id
                        """,
                        audit_id,
                        str(page["id"]),
                        f.category,
                        f.severity,
                        f.finding,
                        f.recommendation,
                    )
                    inserted_finding_rows.append(
                        {
                            "id": str(new_id),
                            "category": f.category,
                            "severity": f.severity,
                            "finding": f.finding,
                            "recommendation": f.recommendation,
                            "page_url": page.get("url", ""),
                        }
                    )
        findings_total += len(audit.findings)
        pages_analyzed += 1

        # Slice 2f: per-finding spec emission. Bounded to
        # _MAX_INLINE_FINDING_CARDS so the catalog cap (≤25 components)
        # isn't tripped on a chatty audit. After the cap, KPI counts
        # still update so the dashboard reflects scale even if
        # individual cards aren't all rendered.
        if surface is not None:
            try:
                await _emit_findings(
                    surface=surface,
                    run_id=agent_run_id,
                    findings=inserted_finding_rows,
                    findings_total=findings_total,
                    pages_analyzed=pages_analyzed,
                )
            except Exception as exc:  # noqa: BLE001
                logger.warning(
                    "on_page_audit.emit_failed",
                    error=str(exc),
                    audit_id=audit_id,
                    page_url=page.get("url"),
                )
        logger.info(
            "on_page_audit.page_done",
            audit_id=audit_id,
            page_url=page["url"],
            findings=len(audit.findings),
            findings_total=findings_total,
            pages_done=pages_analyzed,
        )

    logger.info(
        "on_page_audit.complete",
        audit_id=audit_id,
        run_id=run_id,
        findings_total=findings_total,
        pages_analyzed=pages_analyzed,
    )
    return {
        "audit_id": audit_id,
        "findings_count": findings_total,
        "pages_analyzed": pages_analyzed,
    }


# ── UI Surface helpers (Slice 2f) ─────────────────────────────────────────────


async def _ensure_findings_section(
    surface: UISurface,
    run_id: str | None,
) -> None:
    """Idempotently materialise the Findings Section + Heading inside
    the surface's root. The starter ships only the KPI grid + Empty;
    on_page_audit grows a sibling Section to host per-finding Cards.
    """
    spec = surface.current_spec
    components = spec.get("components", {})
    if _FINDINGS_SECTION_ID in components:
        return
    ops = [
        {
            "op": "add",
            "path": f"/components/{_FINDINGS_HEADING_ID}",
            "value": {
                "type": "Heading",
                "props": {"text": "Findings", "level": 2},
            },
        },
        {
            "op": "add",
            "path": f"/components/{_FINDINGS_SECTION_ID}",
            "value": {
                "type": "Section",
                # Section.props.title is optional; omit rather than null
                # so jsonschema doesn't reject for type mismatch.
                "props": {"children": []},
            },
        },
        {
            "op": "add",
            "path": "/components/a-root/props/children/-",
            "value": _FINDINGS_HEADING_ID,
        },
        {
            "op": "add",
            "path": "/components/a-root/props/children/-",
            "value": _FINDINGS_SECTION_ID,
        },
    ]
    await surface.patch(run_id=run_id, ops=ops)


async def _emit_findings(
    *,
    surface: UISurface,
    run_id: str | None,
    findings: list[dict[str, Any]],
    findings_total: int,
    pages_analyzed: int,
) -> None:
    """Append a Card per inserted finding (capped at _MAX_INLINE_FINDING_CARDS)
    plus a KPI refresh. One ui_patch covers all ops."""
    spec = surface.current_spec
    components = spec.get("components", {})
    findings_section = components.get(_FINDINGS_SECTION_ID, {})
    # Section uses `children`, Card uses `body` (system/component_schema.py).
    existing_count = len(
        findings_section.get("props", {}).get("children", [])
    )

    high_severity_total = sum(
        1
        for f in findings
        if f["severity"] in ("critical", "high")
    )
    # We only know the totals across this batch; full counts come from
    # the cumulative findings_total passed in. The KPI refresh writes
    # both the running findings_total and the cumulative high count
    # delta (caller passes findings_total so we can show progress
    # without a per-finding round-trip to the DB).
    new_components: list[dict[str, Any]] = []
    new_body_refs: list[str] = []
    capacity_left = max(
        0, _MAX_INLINE_FINDING_CARDS - existing_count
    )

    for f in findings[:capacity_left]:
        # Card layout: Heading (finding short title) + Status (severity
        # pill) + Markdown ("why this matters" + page url).
        card_id = f"a-finding-card-{f['id'][:8]}"
        head_id = f"{card_id}-h"
        status_id = f"{card_id}-st"
        body_id = f"{card_id}-md"
        status_kind = _SEVERITY_TO_STATUS_KIND.get(f["severity"], "info")
        new_components.append(
            {
                "op": "add",
                "path": f"/components/{head_id}",
                "value": {
                    "type": "Heading",
                    "props": {
                        "text": _truncate(f["finding"], 200),
                        "level": 3,
                    },
                },
            }
        )
        new_components.append(
            {
                "op": "add",
                "path": f"/components/{status_id}",
                "value": {
                    "type": "Status",
                    "props": {
                        "label": f["severity"],
                        "kind": status_kind,
                    },
                },
            }
        )
        markdown = (
            f"{_truncate(f['recommendation'], 500)}\n\n"
            f"Source: [{f.get('page_url') or 'page'}]({f.get('page_url') or '#'})"
        )
        new_components.append(
            {
                "op": "add",
                "path": f"/components/{body_id}",
                "value": {
                    "type": "Markdown",
                    "props": {"text": markdown},
                },
            }
        )
        new_components.append(
            {
                "op": "add",
                "path": f"/components/{card_id}",
                "value": {
                    "type": "Card",
                    "props": {"body": [head_id, status_id, body_id]},
                },
            }
        )
        new_body_refs.append(card_id)

    ops: list[dict[str, Any]] = list(new_components)
    for cid in new_body_refs:
        ops.append(
            {
                "op": "add",
                "path": f"/components/{_FINDINGS_SECTION_ID}/props/children/-",
                "value": cid,
            }
        )
    # KPI refresh — always emit, regardless of card capacity.
    ops.append(
        {
            "op": "replace",
            "path": "/data",
            "value": {
                **spec.get("data", {}),
                "findings_count": findings_total,
                "pages_analyzed": pages_analyzed,
                "high_severity_delta": (
                    spec.get("data", {}).get("high_severity_delta", 0)
                    + high_severity_total
                ),
            },
        }
    )
    if not ops:
        return
    await surface.patch(run_id=run_id, ops=ops)


def _truncate(text: str, max_len: int) -> str:
    """Hard cap a string for catalog limits (Heading.text<=200,
    Markdown.text<=20000). Adds an ellipsis when actually truncated."""
    if not text:
        return ""
    if len(text) <= max_len:
        return text
    return text[: max_len - 1].rstrip() + "…"
