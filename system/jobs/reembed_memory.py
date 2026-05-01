"""
system/jobs/reembed_memory.py — backfill embeddings on agent_memory_long
rows that were inserted with embedding=NULL via the no-embedding fallback
path in `system.memory.record_learning`.

Why this exists:
  Slice 1c shipped record_learning with a fallback that, when the embed
  call fails (Gemini key invalid, LiteLLM 5xx, etc.), still writes the
  learning row with `embedding IS NULL` and `meta.embed_error = <reason>`
  so the user's memory is not silently lost. Once the upstream cause is
  fixed (key rotation, LiteLLM config), this job re-embeds those rows
  and clears `meta.embed_error`.

Scope:
  - SELECT id, content, meta FROM agent_memory_long
    WHERE embedding IS NULL AND meta ? 'embed_error'
    LIMIT $batch
  - For each row: call embed(content); UPDATE row to set embedding +
    strip meta.embed_error.
  - Idempotent: a successful row no longer matches the WHERE clause.
  - Errors per-row are logged + counted, not raised — one bad row
    shouldn't sink the batch.

Wiring choice (Slice 1d):
  CLI script (scripts/reembed-memory.py) + runbook
  (.rova/runbooks/reembed-memory.md). The existing `inngest_handlers/`
  layer in this repo only carries event-triggered handlers; there is no
  cron / scheduled-trigger pattern to extend. CLI + runbook is the
  smaller diff and matches CLAUDE.md's "if Inngest convention isn't in
  place, leave as callable + CLI". When we wire scheduled-trigger
  Inngest functions later, the inner `reembed_batch(...)` call stays
  identical — only the trigger changes.

DO NOT call this from product runtime paths. It is an admin /
maintenance job. The right call sites are:
  - manual: `scripts/reembed-memory.py --batch 50`
  - future: an Inngest scheduled function (e.g. every 15 min) wrapping
    `reembed_batch(batch=50)` in a step.run.
"""

from __future__ import annotations

import json
from typing import Any

import structlog

from rova_agent.memory.embed import embed
from system.db import get_pool

__all__ = ["reembed_batch", "ReembedResult"]

logger = structlog.get_logger(__name__)


class ReembedResult(dict[str, Any]):
    """Plain dict subclass so callers can json.dumps directly. Keys:
    scanned, embedded, skipped_errors, batch.
    """


async def reembed_batch(*, batch: int = 50) -> ReembedResult:
    """
    Scan up to `batch` rows of agent_memory_long where embedding IS NULL
    and meta has an embed_error tag, re-embed each row, and clear the
    embed_error tag on success. Returns counters.

    Idempotent. Safe to call repeatedly. Will be a no-op once all rows
    are re-embedded (the WHERE clause filters successful rows out).
    """
    pool = await get_pool()
    rows: list[dict[str, Any]]
    async with pool.acquire() as conn:
        records = await conn.fetch(
            """
            SELECT id, content, meta
              FROM public.agent_memory_long
             WHERE embedding IS NULL
               AND meta ? 'embed_error'
             ORDER BY created_at ASC
             LIMIT $1
            """,
            batch,
        )
        rows = [dict(r) for r in records]

    scanned = len(rows)
    embedded = 0
    skipped_errors = 0

    for row in rows:
        row_id = str(row["id"])
        content = row["content"]
        meta = row["meta"] or {}
        if isinstance(meta, str):
            try:
                meta = json.loads(meta)
            except Exception:  # noqa: BLE001
                meta = {}

        try:
            vec = await embed(content, pool=pool)
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "system.jobs.reembed_memory.embed_failed",
                row_id=row_id,
                error=str(exc)[:300],
            )
            skipped_errors += 1
            continue

        # Strip embed_error; keep all other meta keys intact.
        new_meta = {k: v for k, v in (meta or {}).items() if k != "embed_error"}

        # pgvector text format: '[f1,f2,f3,...]'
        vec_text = "[" + ",".join(repr(float(x)) for x in vec) + "]"

        try:
            async with pool.acquire() as conn:
                await conn.execute(
                    """
                    UPDATE public.agent_memory_long
                       SET embedding = $2::vector,
                           meta      = $3::jsonb
                     WHERE id = $1::uuid
                    """,
                    row_id,
                    vec_text,
                    json.dumps(new_meta),
                )
            embedded += 1
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "system.jobs.reembed_memory.update_failed",
                row_id=row_id,
                error=str(exc)[:300],
            )
            skipped_errors += 1

    logger.info(
        "system.jobs.reembed_memory.batch_done",
        scanned=scanned,
        embedded=embedded,
        skipped_errors=skipped_errors,
        batch=batch,
    )
    return ReembedResult(
        scanned=scanned,
        embedded=embedded,
        skipped_errors=skipped_errors,
        batch=batch,
    )
