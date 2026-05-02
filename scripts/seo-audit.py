#!/usr/bin/env python3
"""
scripts/seo-audit.py — repo-root runner for the SEO Auditor skills.

Slice 0c: subcommands for the three Phase-0 skills (synchronous CLI, no Inngest).

    # Crawl a domain (Slice 0b)
    rova-agent/.venv/bin/python scripts/seo-audit.py crawl https://www.ocoya.com/ --max-pages 10

    # Run on-page LLM audit over an existing audit row's pages (Slice 0c)
    rova-agent/.venv/bin/python scripts/seo-audit.py audit <audit_id>

    # Compile findings into a 4-week plan + executive summary (Slice 0c)
    rova-agent/.venv/bin/python scripts/seo-audit.py plan <audit_id>

    # Chain crawl -> audit -> plan
    rova-agent/.venv/bin/python scripts/seo-audit.py full https://www.ocoya.com/ --max-pages 10

Backwards compat: invoking without a subcommand (legacy `seo-audit.py <url>`) is
no longer supported — use `crawl`. Slice 0b's only call site was a manual one.
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
from pathlib import Path
from typing import Any


def _bootstrap_paths() -> None:
    """Make `products.*` and `rova_agent.*` importable, and load .env."""
    repo_root = Path(__file__).resolve().parent.parent
    sys.path.insert(0, str(repo_root))
    sys.path.insert(0, str(repo_root / "rova-agent" / "src"))

    # Honour worktree-local .env without pulling in extra deps.
    env_path = repo_root / ".env"
    if env_path.exists():
        for line in env_path.read_text().splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#") or "=" not in stripped:
                continue
            key, _, value = stripped.partition("=")
            os.environ.setdefault(key.strip(), value.strip())


_bootstrap_paths()

from products.seo_auditor.product import PRODUCT  # noqa: E402
from system.db import acquire, close_pool  # noqa: E402
from system.run import close_run, open_run  # noqa: E402
from system.skills import load_skill  # noqa: E402

site_crawl_run = load_skill(PRODUCT, "site-crawl")
on_page_audit_run = load_skill(PRODUCT, "on-page-audit")
action_plan_compile_run = load_skill(PRODUCT, "action-plan-compile")


# ── Subcommand handlers ──────────────────────────────────────────────────────


async def _cmd_crawl(args: argparse.Namespace) -> int:
    user_id = _resolve_user_id(args)
    inputs: dict[str, Any] = {
        "start_url": args.start_url,
        "max_pages": args.max_pages,
        "user_id": user_id,
        **_optional_run_context(args),
    }
    if getattr(args, "ask_max_pages", False):
        inputs["ask_max_pages"] = True
    result = await site_crawl_run(inputs)
    print(f"audit_id={result['audit_id']}")
    print(f"pages_crawled={result['pages_crawled']}")
    if result.get("status") == "awaiting_human":
        print(f"status=awaiting_human wait_reason={result.get('wait_reason')}")
    return 0


async def _cmd_audit(args: argparse.Namespace) -> int:
    user_id = getattr(args, "user_id", None) or os.environ.get("ROVA_USER_ID")
    inputs: dict[str, Any] = {"audit_id": args.audit_id}
    if user_id:
        inputs["user_id"] = user_id
    inputs.update(_optional_run_context(args))
    result = await on_page_audit_run(inputs)
    print(f"audit_id={result['audit_id']}")
    print(f"pages_analyzed={result['pages_analyzed']}")
    print(f"findings_count={result['findings_count']}")

    # Print a sample of three findings for quick eyeballing.
    # TODO(phase-1-slice-1c): the severity ladder ('critical' > 'high' > 'medium' > 'low' > 'info')
    # is duplicated here, in app/src/lib/audits-db.ts (SEVERITY_RANK), and implicitly
    # in the on-page-audit skill's Pydantic Literal. Open question — does this ladder
    # live in the engine (system/) as a generic primitive, or in the product (since
    # finance/content-creator may have totally different severity vocabularies)?
    # Defer until the second product (Content Creator) forces the call.
    async with acquire(PRODUCT) as conn:
        sample = await conn.fetch(
            f"""
            SELECT severity, category, finding, recommendation
              FROM {PRODUCT.ext_schema}.findings
             WHERE audit_id = $1::uuid
             ORDER BY
               CASE severity
                 WHEN 'critical' THEN 0
                 WHEN 'high'     THEN 1
                 WHEN 'medium'   THEN 2
                 WHEN 'low'      THEN 3
                 ELSE 4
               END,
               created_at
             LIMIT 3
            """,
            args.audit_id,
        )
    print("\n--- Sample findings (top 3 by severity) ---")
    for i, row in enumerate(sample, 1):
        print(f"{i}. [{row['severity']}/{row['category']}] {row['finding']}")
        print(f"   -> {row['recommendation']}")
    return 0


def _resolve_user_id(args: argparse.Namespace) -> str:
    """Resolve user_id from CLI flag or ROVA_USER_ID env. No dev-user fallback
    (Slice 2b — multi-tenant). Caller must set one of these."""
    user_id = getattr(args, "user_id", None) or os.environ.get("ROVA_USER_ID")
    if not user_id:
        raise SystemExit(
            "error: --user-id flag or ROVA_USER_ID env var is required "
            "(multi-tenant; the dev-user fallback was removed in Slice 2b). "
            "Run scripts/seed-test-user.sh to mint a real user, then export "
            "its id."
        )
    return user_id


async def _cmd_plan(args: argparse.Namespace) -> int:
    user_id = _resolve_user_id(args)
    inputs: dict[str, Any] = {"audit_id": args.audit_id, "user_id": user_id}
    inputs.update(_optional_run_context(args))
    result = await action_plan_compile_run(inputs)
    print(f"audit_id={result['audit_id']}")
    print(f"actions_count={result['actions_count']}")
    print("\n--- Executive summary ---")
    print(result["summary"])
    return 0


async def _cmd_full(args: argparse.Namespace) -> int:
    user_id = _resolve_user_id(args)
    run_ctx = _optional_run_context(args)
    # Slice 2f: open an agent_run on first dispatch so the chat-message
    # API route's HITL re-dispatch path can find it via
    # (thread_id, status='awaiting_human'). Caller (re-dispatch) passes
    # --run-id to reuse the existing row; first dispatch omits it.
    opened_here = False
    if not run_ctx.get("run_id"):
        opened_run_id = await open_run(
            product=PRODUCT,
            user_id=user_id,
            goal=f"SEO audit for {args.start_url}",
            thread_id=run_ctx.get("thread_id"),
        )
        run_ctx["run_id"] = opened_run_id
        opened_here = True
        print(f"[run] agent_run_id={opened_run_id}")

    crawl_inputs: dict[str, Any] = {
        "start_url": args.start_url,
        "max_pages": args.max_pages,
        "user_id": user_id,
        **run_ctx,
    }
    if getattr(args, "ask_max_pages", False):
        crawl_inputs["ask_max_pages"] = True
    crawl_result = await site_crawl_run(crawl_inputs)
    if crawl_result.get("status") == "awaiting_human":
        # HITL gate fired — return now, the chat-message API route
        # will re-dispatch when the user submits the Form. We do NOT
        # close_run here — site_crawl flipped status to awaiting_human
        # and the run resumes on next dispatch.
        print(
            f"[crawl] awaiting_human wait_reason={crawl_result.get('wait_reason')}"
        )
        return 0
    audit_id = crawl_result["audit_id"]
    # Re-dispatch path: subsequent skills must reuse the audit_id we
    # just resumed/created. Even on the first-time path (no inputs
    # audit_id), site_crawl returns the new id, so this is uniform.
    run_ctx = {**run_ctx, "audit_id": str(audit_id)}
    print(f"[crawl] audit_id={audit_id} pages_crawled={crawl_result['pages_crawled']}")

    try:
        audit_inputs: dict[str, Any] = {
            "audit_id": str(audit_id),
            "user_id": user_id,
            **run_ctx,
        }
        # on_page_audit doesn't take user_id today (it falls back to
        # _NIL_UUID for llm_chat); pass user_id only when we have one so
        # ui surface emission can fire.
        audit_result = await on_page_audit_run(audit_inputs)
        print(
            f"[audit] pages_analyzed={audit_result['pages_analyzed']} "
            f"findings_count={audit_result['findings_count']}"
        )

        plan_inputs: dict[str, Any] = {
            "audit_id": str(audit_id),
            "user_id": user_id,
            **run_ctx,
        }
        plan_result = await action_plan_compile_run(plan_inputs)
        print(f"[plan] actions_count={plan_result['actions_count']}")
        print("\n--- Executive summary ---")
        print(plan_result["summary"])
    except Exception as exc:
        if opened_here:
            try:
                await close_run(run_ctx["run_id"], status="failed", error=str(exc))
            except Exception:
                pass
        raise
    if opened_here:
        await close_run(run_ctx["run_id"], status="done")
    return 0


def _optional_run_context(args: argparse.Namespace) -> dict[str, Any]:
    """Slice 2f: thread (goal_id, thread_id, run_id, audit_id) through
    skill inputs when the caller (the API route or a manual re-dispatch)
    supplies them. Empty dict on the legacy CLI path keeps existing
    behaviour unchanged."""
    out: dict[str, Any] = {}
    for attr in ("goal_id", "thread_id", "run_id", "audit_id"):
        value = getattr(args, attr, None)
        if value:
            out[attr] = value
    return out


def _add_run_context_flags(
    parser: argparse.ArgumentParser,
    *,
    exclude: tuple[str, ...] = (),
    include_ask_max_pages: bool = False,
) -> None:
    """Slice 2f: shared `--goal-id`/`--thread-id`/`--run-id`/`--audit-id`
    flags. The /api/audits/run subprocess invocation passes these so
    skill emissions (ui_set_data / ui_patch / chat ack) can target the
    right surface + thread.

    `exclude` lets a subcommand suppress a flag it already takes as a
    positional (e.g. `audit <audit_id>` already has audit_id positional).
    """
    if "goal_id" not in exclude:
        parser.add_argument(
            "--goal-id",
            dest="goal_id",
            default=None,
            help="public.ui_surface.goal_id (optional). When supplied "
                 "skills emit ui_set_data + ui_patch into the surface.",
        )
    if "thread_id" not in exclude:
        parser.add_argument(
            "--thread-id",
            dest="thread_id",
            default=None,
            help="public.chat_thread.id (optional). When supplied, "
                 "completion emits are paired with a chat ack in one tx.",
        )
    if "run_id" not in exclude:
        parser.add_argument(
            "--run-id",
            dest="run_id",
            default=None,
            help="public.agent_runs.id (optional). When supplied, "
                 "ui_surface_event.run_id links the patch to the run.",
        )
    if "audit_id" not in exclude:
        parser.add_argument(
            "--audit-id",
            dest="audit_id",
            default=None,
            help="ext_seo_auditor.audits.id (optional). When supplied, "
                 "site-crawl reuses the row instead of INSERTing a new "
                 "one (HITL re-dispatch path).",
        )
    if include_ask_max_pages:
        parser.add_argument(
            "--ask-max-pages",
            dest="ask_max_pages",
            action="store_true",
            default=False,
            help="HITL gate: emit a Form into the surface asking the "
                 "user to pick max_pages (5/25/100); set agent_runs to "
                 "'awaiting_human' and return early. Only meaningful "
                 "when --goal-id and --thread-id are also set.",
        )


# ── Dispatcher ───────────────────────────────────────────────────────────────


async def _dispatch(args: argparse.Namespace) -> int:
    try:
        return await args.func(args)
    finally:
        await close_pool()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Run SEO Auditor skills (Phase 0 PoC #1)."
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    p_crawl = subparsers.add_parser("crawl", help="Crawl a domain into ext_seo_auditor.pages.")
    p_crawl.add_argument("start_url", help="Origin URL (e.g. https://www.ocoya.com/)")
    p_crawl.add_argument(
        "--max-pages", type=int, default=10, help="Cap on pages fetched (default 10)."
    )
    p_crawl.add_argument(
        "--user-id",
        help="public.profiles.id of the caller (multi-tenant; required). "
             "Falls back to ROVA_USER_ID env if unset.",
    )
    _add_run_context_flags(p_crawl, include_ask_max_pages=True)
    p_crawl.set_defaults(func=_cmd_crawl)

    p_audit = subparsers.add_parser(
        "audit", help="Run on-page LLM audit over an existing audit's pages."
    )
    p_audit.add_argument("audit_id", help="ext_seo_auditor.audits.id (uuid).")
    p_audit.add_argument(
        "--user-id",
        help="public.profiles.id of the caller (optional for the audit "
             "subcommand; required to materialise the UI surface).",
    )
    _add_run_context_flags(p_audit, exclude=("audit_id",))
    p_audit.set_defaults(func=_cmd_audit)

    p_plan = subparsers.add_parser(
        "plan", help="Compile findings into a 4-week action plan + summary."
    )
    p_plan.add_argument("audit_id", help="ext_seo_auditor.audits.id (uuid).")
    p_plan.add_argument(
        "--user-id",
        help="public.profiles.id of the caller (multi-tenant; required). "
             "Falls back to ROVA_USER_ID env if unset.",
    )
    _add_run_context_flags(p_plan, exclude=("audit_id",))
    p_plan.set_defaults(func=_cmd_plan)

    p_full = subparsers.add_parser(
        "full", help="Chain crawl -> audit -> plan for one URL."
    )
    p_full.add_argument("start_url", help="Origin URL to crawl.")
    p_full.add_argument(
        "--max-pages", type=int, default=10, help="Cap on pages fetched (default 10)."
    )
    p_full.add_argument(
        "--user-id",
        help="public.profiles.id of the caller (multi-tenant; required). "
             "Falls back to ROVA_USER_ID env if unset.",
    )
    _add_run_context_flags(p_full, include_ask_max_pages=True)
    p_full.set_defaults(func=_cmd_full)

    args = parser.parse_args()
    return asyncio.run(_dispatch(args))


if __name__ == "__main__":
    sys.exit(main())
