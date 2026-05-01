#!/usr/bin/env python3
"""
scripts/reembed-memory.py — admin runner for system.jobs.reembed_memory.

Re-embed `agent_memory_long` rows that were inserted with embedding=NULL
via the no-embedding fallback path (records where meta.embed_error is
set). Idempotent. Safe to re-run.

Examples:
    rova-agent/.venv/bin/python scripts/reembed-memory.py --batch 50
    rova-agent/.venv/bin/python scripts/reembed-memory.py --batch 50 --loop

Prerequisites:
  - Working LiteLLM proxy + valid Gemini API key (Slice 1d ships with
    the Gemini key still invalid; this script will simply log
    `embed_failed` for each row until the key is rotated). See
    .rova/runbooks/reembed-memory.md.
"""

from __future__ import annotations

import argparse
import asyncio
import json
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

from system.db import close_pool  # noqa: E402
from system.jobs.reembed_memory import reembed_batch  # noqa: E402


async def _run(args: argparse.Namespace) -> int:
    try:
        if not args.loop:
            result = await reembed_batch(batch=args.batch)
            print(json.dumps(result))
            return 0
        # Loop mode: run until a batch returns scanned=0 (nothing left).
        total = {"scanned": 0, "embedded": 0, "skipped_errors": 0}
        while True:
            result = await reembed_batch(batch=args.batch)
            print(json.dumps(result))
            for k in ("scanned", "embedded", "skipped_errors"):
                total[k] += result.get(k, 0)
            if result.get("scanned", 0) == 0:
                break
            if args.max_iters and (total["scanned"] // args.batch) >= args.max_iters:
                print(json.dumps({"warning": "max_iters reached", "total": total}))
                break
        print(json.dumps({"total": total}))
        return 0
    finally:
        await close_pool()


def main() -> int:
    parser = argparse.ArgumentParser(prog="reembed-memory")
    parser.add_argument("--batch", type=int, default=50)
    parser.add_argument(
        "--loop",
        action="store_true",
        help="keep running batches until none remain",
    )
    parser.add_argument(
        "--max-iters",
        type=int,
        default=20,
        help="loop-mode safety cap on number of batches",
    )
    args = parser.parse_args()
    return asyncio.run(_run(args))


if __name__ == "__main__":
    sys.exit(main())
