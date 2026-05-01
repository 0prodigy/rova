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

from products.seo_auditor.skills.action_plan_compile.skill import (  # noqa: E402
    run as action_plan_compile_run,
)
from products.seo_auditor.skills.on_page_audit.skill import run as on_page_audit_run  # noqa: E402
from products.seo_auditor.skills.site_crawl.skill import run as site_crawl_run  # noqa: E402
from rova_agent.db import close_pool, get_pool  # noqa: E402


# ── Subcommand handlers ──────────────────────────────────────────────────────


async def _cmd_crawl(args: argparse.Namespace) -> int:
    result = await site_crawl_run(
        {"start_url": args.start_url, "max_pages": args.max_pages}
    )
    print(f"audit_id={result['audit_id']}")
    print(f"pages_crawled={result['pages_crawled']}")
    return 0


async def _cmd_audit(args: argparse.Namespace) -> int:
    result = await on_page_audit_run({"audit_id": args.audit_id})
    print(f"audit_id={result['audit_id']}")
    print(f"pages_analyzed={result['pages_analyzed']}")
    print(f"findings_count={result['findings_count']}")

    # Print a sample of three findings for quick eyeballing.
    pool = await get_pool()
    async with pool.acquire() as conn:
        sample = await conn.fetch(
            """
            SELECT severity, category, finding, recommendation
              FROM ext_seo_auditor.findings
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


async def _cmd_plan(args: argparse.Namespace) -> int:
    result = await action_plan_compile_run({"audit_id": args.audit_id})
    print(f"audit_id={result['audit_id']}")
    print(f"actions_count={result['actions_count']}")
    print("\n--- Executive summary ---")
    print(result["summary"])
    return 0


async def _cmd_full(args: argparse.Namespace) -> int:
    crawl_result = await site_crawl_run(
        {"start_url": args.start_url, "max_pages": args.max_pages}
    )
    audit_id = crawl_result["audit_id"]
    print(f"[crawl] audit_id={audit_id} pages_crawled={crawl_result['pages_crawled']}")

    audit_result = await on_page_audit_run({"audit_id": audit_id})
    print(
        f"[audit] pages_analyzed={audit_result['pages_analyzed']} "
        f"findings_count={audit_result['findings_count']}"
    )

    plan_result = await action_plan_compile_run({"audit_id": audit_id})
    print(f"[plan] actions_count={plan_result['actions_count']}")
    print("\n--- Executive summary ---")
    print(plan_result["summary"])
    return 0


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
    p_crawl.set_defaults(func=_cmd_crawl)

    p_audit = subparsers.add_parser(
        "audit", help="Run on-page LLM audit over an existing audit's pages."
    )
    p_audit.add_argument("audit_id", help="ext_seo_auditor.audits.id (uuid).")
    p_audit.set_defaults(func=_cmd_audit)

    p_plan = subparsers.add_parser(
        "plan", help="Compile findings into a 4-week action plan + summary."
    )
    p_plan.add_argument("audit_id", help="ext_seo_auditor.audits.id (uuid).")
    p_plan.set_defaults(func=_cmd_plan)

    p_full = subparsers.add_parser(
        "full", help="Chain crawl -> audit -> plan for one URL."
    )
    p_full.add_argument("start_url", help="Origin URL to crawl.")
    p_full.add_argument(
        "--max-pages", type=int, default=10, help="Cap on pages fetched (default 10)."
    )
    p_full.set_defaults(func=_cmd_full)

    args = parser.parse_args()
    return asyncio.run(_dispatch(args))


if __name__ == "__main__":
    sys.exit(main())
