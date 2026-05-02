#!/usr/bin/env python3
"""
scripts/cross-product-retrieval-smoke.py — exercise pgvector retrieval
across both PoC products end-to-end against the live cloud Supabase.

Phase-1 exit criterion: `agent_memory_long pgvector retrieval live and
exercised by both products`. This script is the proof point — it loads
each product's PRODUCT context, calls system.memory.retrieve_similar
with cross_product=True, asserts >=1 result, and prints the source-product
distribution of the top-k.

Idempotent / read-only. Safe to re-run.

Usage:
    rova-agent/.venv/bin/python scripts/cross-product-retrieval-smoke.py
"""

from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path


def _bootstrap_paths() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    sys.path.insert(0, str(repo_root))
    sys.path.insert(0, str(repo_root / "rova-agent" / "src"))
    for env_name in (".env", ".env.local"):
        env_path = repo_root / env_name
        if env_path.exists():
            for line in env_path.read_text().splitlines():
                stripped = line.strip()
                if not stripped or stripped.startswith("#") or "=" not in stripped:
                    continue
                key, _, value = stripped.partition("=")
                os.environ.setdefault(key.strip(), value.strip())


_bootstrap_paths()


async def main() -> int:
    from products.career_ops.product import PRODUCT as CAREER
    from products.seo_auditor.product import PRODUCT as SEO
    from system.db import close_pool
    from system.memory import retrieve_similar

    user_id = os.environ.get("ROVA_USER_ID")
    if not user_id:
        print(
            "error: ROVA_USER_ID env var is required (multi-tenant; the "
            "dev-user fallback was burned in Slice 2b). Run "
            "scripts/seed-test-user.sh to mint a real user, then export "
            "its id.",
            file=sys.stderr,
        )
        return 1

    print("# Cross-product retrieval smoke")
    print(f"user_id={user_id}")

    queries = [
        ("seo-auditor", SEO, "What lessons came out of recent runs?"),
        ("career-ops", CAREER, "Highlights from past goal runs."),
    ]

    for label, product, q in queries:
        print(f"\n## context_product={label}  cross_product=True  query={q!r}")
        items = await retrieve_similar(
            product=product,
            user_id=user_id,
            query=q,
            top_k=5,
            cross_product=True,
        )
        assert items, f"no items returned for {label} cross-product query"
        dist: dict[str, int] = {}
        for it in items:
            src = (it.meta or {}).get("product", "<unknown>")
            dist[src] = dist.get(src, 0) + 1
        top = items[0]
        top_src = (top.meta or {}).get("product", "<unknown>")
        print(f"  results={len(items)}  source_dist={dist}")
        print(
            f"  top1: product={top_src}  kind={top.kind.value}  "
            f"preview={top.content[:100]!r}"
        )

    print("\n## context_product=seo-auditor  cross_product=False  baseline")
    items = await retrieve_similar(
        product=SEO,
        user_id=user_id,
        query="meta descriptions and headings improvements",
        top_k=5,
        cross_product=False,
    )
    same_only = all(
        (it.meta or {}).get("product") == "seo-auditor" for it in items
    )
    print(f"  results={len(items)}  same-product-only ok={same_only}")
    for it in items:
        print(f"  - kind={it.kind.value}  preview={it.content[:80]!r}")

    await close_pool()
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
