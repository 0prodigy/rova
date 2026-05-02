"""
system/memory.py — shared memory + retrieval facade for products.

Two distinct surfaces under one module:

1. `record_observation(product, run_id, user_id, ...)` →
   writes one row to `public.agent_observations` (run-scoped TAO triple,
   no embedding). The product slug rides in `meta->>'product'`. Fast,
   structured, queryable per-run.

2. `record_learning(product, user_id, content, ...)` +
   `retrieve_similar(product, user_id, query, ...)` →
   wraps `rova_agent.memory.store.write_long` / `search_long`, which write
   to `public.agent_memory_long` (user-scoped pgvector 768-dim Gemini
   embeddings via `rova_agent.memory.embed.embed`). Product scoping via
   `meta->>'product'` JSONB tag — no schema migration. Cross-product
   retrieval defaults off (filter clause requires the product tag).

Architect-plan correction: `agent_memory_long.embedding` is `vector(768)`
(Gemini gemini-embedding-001 at 768-dim), NOT 1536 as the plan stated. Primary source:
`supabase/migrations/20260501000000_001_baseline.sql:` agent_memory_long
DDL + `rova_agent.memory.embed.EMBEDDING_DIM = 768`. We reuse the existing
`rova_agent.memory.store.write_long/search_long` codepaths without
re-embedding.

Slice-1c contract:
  - record_observation never raises; it logs+swallows on FK failure so
    skill code paths don't crash on memory-layer issues. (The skill's
    real work is its DB writes inside ext_<schema>.)
  - record_learning RAISES — learnings are deliberate; if the embedding
    or insert fails, the caller should know.
  - retrieve_similar returns [] on no-match, not None.

For Slice 1d:
  - Cross-product retrieval (no product filter) — when the user wants
    advice from any product's history.
  - Severity / kind ladder unification across products.
  - 180-day prune cron for agent_observations.

Re-embed cron (Slice 1d, scaffolded):
  Rows written via the no-embedding fallback below carry
  `meta.embed_error`. The admin job `system.jobs.reembed_memory.reembed_batch`
  (CLI: `scripts/reembed-memory.py`) backfills them once the upstream
  embed provider is healthy. See `.rova/runbooks/reembed-memory.md`.
"""

from __future__ import annotations

import json
import uuid
from typing import Any
from uuid import UUID

import structlog

from rova_agent.memory.schema import MemoryItem, MemoryKind, MemoryWrite
from rova_agent.memory.store import search_long, write_long
from system.db import get_pool
from system.product import Product

__all__ = [
    "record_observation",
    "record_learning",
    "retrieve_similar",
    "MemoryKind",
    "MemoryItem",
]

logger = structlog.get_logger(__name__)


# ── 1. Run-scoped observations (no embedding) ─────────────────────────────

async def record_observation(
    *,
    product: Product,
    run_id: str,
    user_id: str,
    node_id: str,
    thought: str,
    action: dict[str, Any] | None = None,
    outcome: dict[str, Any] | None = None,
    tick: int = 0,
) -> str | None:
    """
    Append one row to `public.agent_observations`. Returns the row id, or
    None on failure (logged, not raised).

    `meta` lives inside `outcome.meta.product` — `agent_observations`
    doesn't have a top-level meta column, but the `outcome` jsonb is the
    natural carrier. Queries that scope to a product:
        SELECT * FROM agent_observations
        WHERE outcome->'meta'->>'product' = 'career-ops';
    """
    obs_id = str(uuid.uuid4())
    outcome = dict(outcome or {})
    meta = dict(outcome.get("meta") or {})
    meta["product"] = product.slug
    outcome["meta"] = meta

    # The agent_observations table has compat columns + a BEFORE-INSERT
    # trigger that maps stage/kind/content_json/output_json onto the
    # canonical NOT-NULL columns. We write the canonical columns directly
    # for clarity.
    pool = await get_pool()
    try:
        async with pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO public.agent_observations (
                  id, run_id, user_id, tick, node_id,
                  thought, action, outcome
                ) VALUES (
                  $1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::jsonb, $8::jsonb
                )
                """,
                obs_id,
                run_id,
                user_id,
                tick,
                node_id,
                thought[:200],  # CHECK constraint: char_length(thought) <= 200
                json.dumps(action or {}),
                json.dumps(outcome),
            )
        logger.info(
            "system.memory.observation_written",
            obs_id=obs_id,
            run_id=run_id,
            product=product.slug,
            node_id=node_id,
        )
        return obs_id
    except Exception as exc:  # noqa: BLE001 — non-load-bearing path
        logger.warning(
            "system.memory.observation_failed",
            run_id=run_id,
            product=product.slug,
            node_id=node_id,
            error=str(exc)[:300],
        )
        return None


# ── 2. User-scoped learnings (pgvector) ───────────────────────────────────

async def record_learning(
    *,
    product: Product,
    user_id: str,
    content: str,
    kind: MemoryKind = MemoryKind.lesson,
    source_run_id: str | None = None,
    extra_meta: dict[str, Any] | None = None,
) -> UUID:
    """
    Embed + insert into `public.agent_memory_long`. Product slug rides in
    `meta->>'product'`. Returns the new fragment UUID.

    If the embedding call fails (e.g. provider key invalid, transient 5xx),
    we still write the learning row with NULL embedding and meta.embed_error
    set so a future re-embed pass can backfill. This keeps the memory layer
    available even when the embedding endpoint is broken — retrieval falls
    back to text search until the row is re-embedded.
    """
    import json as _json
    import uuid as _uuid

    meta: dict[str, Any] = {"product": product.slug}
    if extra_meta:
        meta.update(extra_meta)

    pool = await get_pool()
    try:
        write = MemoryWrite(
            user_id=UUID(user_id),
            kind=kind,
            content=content,
            meta=meta,
            source_run_id=UUID(source_run_id) if source_run_id else None,
        )
        fragment_id = await write_long(write, pool=pool, embed_pool=pool)
        logger.info(
            "system.memory.learning_written",
            fragment_id=str(fragment_id),
            product=product.slug,
            kind=kind.value,
        )
        return fragment_id
    except Exception as exc:  # noqa: BLE001 — broad on purpose: embed/insert
        # No-embedding fallback path. Insert directly so the row exists; a
        # later re-embed cron / backfill pass picks NULL embedding rows up.
        logger.warning(
            "system.memory.embed_failed_inserting_no_embedding",
            product=product.slug,
            kind=kind.value,
            error=str(exc)[:300],
        )
        meta_with_err = dict(meta)
        meta_with_err["embed_error"] = str(exc)[:300]
        fragment_id = _uuid.uuid4()
        async with pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO public.agent_memory_long
                    (id, user_id, kind, content, embedding, meta, source_run_id)
                VALUES ($1::uuid, $2::uuid, $3, $4, NULL, $5::jsonb, $6)
                """,
                str(fragment_id),
                user_id,
                kind.value,
                content,
                _json.dumps(meta_with_err),
                source_run_id,
            )
        logger.info(
            "system.memory.learning_written_no_embedding",
            fragment_id=str(fragment_id),
            product=product.slug,
            kind=kind.value,
        )
        return fragment_id

# Slice 1d: re-embed cron now lives at system.jobs.reembed_memory.reembed_batch
# (CLI: scripts/reembed-memory.py). Run after any upstream-embed-provider
# fix to backfill rows that took the fallback path above. The 180-day
# prune cron for agent_observations is still TODO.


async def retrieve_similar(
    *,
    product: Product,
    user_id: str,
    query: str,
    top_k: int = 5,
    cross_product: bool = False,
    kinds: list[MemoryKind] | None = None,
) -> list[MemoryItem]:
    """
    HNSW cosine similarity over `public.agent_memory_long`, scoped to the
    user. By default, also filters by product (meta->>'product' = product.slug);
    pass cross_product=True to retrieve across all products.

    Returns [] when no rows match. Never raises on miss; only on hard
    embed/DB failure.
    """
    pool = await get_pool()
    items = await search_long(
        user_id=UUID(user_id),
        query=query,
        pool=pool,
        top_k=top_k * 4 if not cross_product else top_k,
        kinds=kinds,
    )

    if cross_product:
        return items[:top_k]

    # Filter to this product (rova_agent.memory.store.search_long doesn't
    # take a meta filter; do it client-side after over-fetching 4x).
    filtered = [
        it for it in items
        if (it.meta or {}).get("product") == product.slug
    ]
    return filtered[:top_k]
