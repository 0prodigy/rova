#!/usr/bin/env python3
"""
scripts/seo-audit.py — repo-root runner for the SEO Auditor `site-crawl` skill.

Slice 0b: direct CLI invocation (no Inngest, no LiteLLM). Reuses rova-agent's
asyncpg pool and Settings. Run from repo root with the rova-agent venv:

    rova-agent/.venv/bin/python scripts/seo-audit.py https://www.ocoya.com/ --max-pages 10

Or via uv:

    cd rova-agent && uv run python ../scripts/seo-audit.py https://www.ocoya.com/ --max-pages 10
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

from products.seo_auditor.skills.site_crawl.skill import run as site_crawl_run  # noqa: E402
from rova_agent.db import close_pool  # noqa: E402


async def _amain(start_url: str, max_pages: int) -> int:
    try:
        result = await site_crawl_run({"start_url": start_url, "max_pages": max_pages})
    finally:
        await close_pool()
    print(f"audit_id={result['audit_id']}")
    print(f"pages_crawled={result['pages_crawled']}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Run the seo-auditor site-crawl skill.")
    parser.add_argument("start_url", help="Origin URL to crawl (e.g. https://www.ocoya.com/)")
    parser.add_argument("--max-pages", type=int, default=10, help="Cap on pages fetched (default 10).")
    args = parser.parse_args()
    return asyncio.run(_amain(args.start_url, args.max_pages))


if __name__ == "__main__":
    sys.exit(main())
