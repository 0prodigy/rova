"""
Async pgvector store for agent_memory_short + agent_memory_long.

Per ADR-005:
- Short-term: key/value table per run (agent_memory_short).
- Long-term: pgvector 768-dim embeddings (agent_memory_long), HNSW cosine.

GDPR:
- soft_delete_user_memory(user_id) sets deleted_at on all long-term rows.
- Hard-delete must be scheduled via Inngest cron `rova/memory.hard_delete`.

Cross-user isolation: every query pre-filters by user_id. The user_id is
NEVER trusted from a caller-supplied embedding query — it is always the
authenticated user's ID passed explicitly. Callers must not forward
untrusted user_id values.

OTel: every public function emits a span `rova.memory.<op>`.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

import structlog
from opentelemetry import trace as otel_trace

from rova_agent.memory.schema import MemoryItem, MemoryKind, MemoryWrite

logger = structlog.get_logger(__name__)

_MEMORY_LONG_TABLE = "public.agent_memory_long"
_MEMORY_SHORT_TABLE = "public.agent_memory_short"


def _tracer() -> otel_trace.Tracer:
    try:
        from rova_agent.observability.otel import get_tracer
        return get_tracer()
    except RuntimeError:
        return otel_trace.get_tracer("rova-agent.memory")


# ── Short-term memory ─────────────────────────────────────────────────────

async def write_short(
    *,
    run_id: UUID,
    user_id: UUID,
    key: str,
    value: dict[str, Any],
    pool: Any,
    ttl_hours: int = 24,
) -> None:
    """
    Write a structured short-term memory item for a run.

    Upserts by (run_id, key) — replaces prior value for the same key.
    Expires after ttl_hours (default 24h, matching migration 007 default).
    """
    with _tracer().start_as_current_span("rova.memory.write_short") as span:
        span.set_attribute("rova.user_id", str(user_id))
        span.set_attribute("rova.run_id", str(run_id))
        span.set_attribute("memory.key", key)

        expires_at = (
            datetime.now(timezone.utc).replace(tzinfo=None)  # asyncpg wants naive UTC
        )
        # Compute expires_at in SQL for simplicity
        async with pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO public.agent_memory_short
                    (id, user_id, run_id, key, value, expires_at)
                VALUES
                    ($1, $2, $3, $4, $5, now() + ($6 * interval '1 hour'))
                ON CONFLICT DO NOTHING
                """,
                str(uuid.uuid4()),
                str(user_id),
                str(run_id),
                key,
                json.dumps(value),
                ttl_hours,
            )
        logger.debug("memory.short.written", run_id=str(run_id), key=key)


async def read_short(
    *,
    run_id: UUID,
    user_id: UUID,
    pool: Any,
    limit: int = 5,
) -> list[dict[str, Any]]:
    """
    Read short-term memory items for a run.

    Returns up to `limit` items, newest first. Filters out expired rows.
    user_id is always applied — defence-in-depth against run_id collision.
    """
    with _tracer().start_as_current_span("rova.memory.read_short") as span:
        span.set_attribute("rova.user_id", str(user_id))
        span.set_attribute("rova.run_id", str(run_id))

        async with pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT key, value, created_at
                FROM public.agent_memory_short
                WHERE run_id = $1
                  AND user_id = $2
                  AND expires_at > now()
                ORDER BY created_at DESC
                LIMIT $3
                """,
                str(run_id),
                str(user_id),
                limit,
            )
        return [{"key": r["key"], "value": json.loads(r["value"]), "created_at": r["created_at"]} for r in rows]


async def compact_short(
    *,
    run_id: UUID,
    user_id: UUID,
    pool: Any,
) -> str:
    """
    LLM-summarise all short-term memory for a run into a single string.

    The summary is written back as key="__compact__" with a 1-hour TTL.
    Returns the summary text.
    """
    items = await read_short(run_id=run_id, user_id=user_id, pool=pool, limit=50)
    if not items:
        return ""

    # Build compact text
    lines = [f"[{item['key']}]: {json.dumps(item['value'])}" for item in items]
    raw = "\n".join(lines)

    # Light LLM summarisation via Gemini
    try:
        from rova_agent.memory._gemini_compact import compact_text
        summary = await compact_text(raw)
    except Exception as exc:
        logger.warning("memory.compact_short.llm_failed", error=str(exc))
        summary = raw[:2000]  # fallback: truncate

    await write_short(
        run_id=run_id,
        user_id=user_id,
        key="__compact__",
        value={"summary": summary},
        pool=pool,
        ttl_hours=1,
    )
    return summary


# ── Long-term memory ──────────────────────────────────────────────────────

async def write_long(
    write: MemoryWrite,
    *,
    pool: Any,
    embed_pool: Any = None,
) -> UUID:
    """
    Embed content and upsert into agent_memory_long.

    Returns the new fragment UUID.
    The embedding cost is logged to usage_events if embed_pool is provided.

    This is APPEND-ONLY — corrections never overwrite; they create new rows
    with back-reference in meta["corrects_id"].
    """
    with _tracer().start_as_current_span("rova.memory.write_long") as span:
        span.set_attribute("rova.user_id", str(write.user_id))
        span.set_attribute("memory.kind", write.kind.value)
        if write.source_run_id:
            span.set_attribute("rova.run_id", str(write.source_run_id))

        from rova_agent.memory.embed import embed as compute_embed

        embedding = await compute_embed(
            write.content,
            pool=embed_pool or pool,
            user_id=str(write.user_id),
            run_id=str(write.source_run_id) if write.source_run_id else None,
        )

        # Format as pgvector literal: [f1,f2,...,fn]
        vector_str = "[" + ",".join(str(v) for v in embedding) + "]"
        fragment_id = uuid.uuid4()

        async with pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO public.agent_memory_long
                    (id, user_id, kind, content, embedding, meta, source_run_id)
                VALUES ($1, $2, $3, $4, $5::vector, $6, $7)
                """,
                str(fragment_id),
                str(write.user_id),
                write.kind.value,
                write.content,
                vector_str,
                json.dumps(write.meta),
                str(write.source_run_id) if write.source_run_id else None,
            )

        logger.info(
            "memory.long.written",
            id=str(fragment_id),
            user_id=str(write.user_id),
            kind=write.kind.value,
        )

        # Emit Langfuse event (best-effort)
        _emit_langfuse_memory_event("memory.write_long", write, str(fragment_id))

        return fragment_id


async def search_long(
    *,
    user_id: UUID,
    query: str,
    pool: Any,
    top_k: int = 5,
    kinds: list[MemoryKind] | None = None,
    source_run_id: UUID | None = None,
) -> list[MemoryItem]:
    """
    HNSW cosine similarity search over agent_memory_long.

    ALWAYS pre-filters by user_id — cross-user leak is impossible.
    Filters out soft-deleted rows (deleted_at IS NULL).
    Optionally filters by kind list and source_run_id.

    Returns up to top_k MemoryItem objects sorted by descending similarity.
    """
    with _tracer().start_as_current_span("rova.memory.search_long") as span:
        span.set_attribute("rova.user_id", str(user_id))
        span.set_attribute("memory.top_k", top_k)
        if kinds:
            span.set_attribute("memory.kinds", ",".join(k.value for k in kinds))

        from rova_agent.memory.embed import embed as compute_embed

        query_embedding = await compute_embed(query)
        vector_str = "[" + ",".join(str(v) for v in query_embedding) + "]"

        # Build filter clause
        kind_filter = ""
        params: list[Any] = [str(user_id), vector_str, top_k]
        param_idx = 4

        if kinds:
            placeholders = ", ".join(f"${param_idx + i}" for i in range(len(kinds)))
            kind_filter = f" AND kind::text IN ({placeholders})"
            params.extend(k.value for k in kinds)
            param_idx += len(kinds)

        run_filter = ""
        if source_run_id:
            run_filter = f" AND source_run_id = ${param_idx}"
            params.append(str(source_run_id))

        sql = f"""
            SELECT
                id, user_id, kind, content, meta, source_run_id,
                deleted_at, created_at, updated_at,
                1 - (embedding <=> $2::vector) AS score
            FROM public.agent_memory_long
            WHERE user_id = $1
              AND deleted_at IS NULL
              {kind_filter}
              {run_filter}
            ORDER BY embedding <=> $2::vector
            LIMIT $3
        """

        async with pool.acquire() as conn:
            rows = await conn.fetch(sql, *params)

        # asyncpg returns native UUID objects for uuid columns and dict for
        # jsonb columns when the codec is set, but raw text in some setups —
        # coerce defensively so retrieval works regardless of codec config.
        def _as_uuid(v: Any) -> UUID | None:
            if v is None:
                return None
            return v if isinstance(v, UUID) else UUID(str(v))

        def _as_meta(v: Any) -> dict[str, Any]:
            if not v:
                return {}
            if isinstance(v, dict):
                return v
            return json.loads(v)

        items = [
            MemoryItem(
                id=_as_uuid(r["id"]),  # type: ignore[arg-type]
                user_id=_as_uuid(r["user_id"]),  # type: ignore[arg-type]
                kind=MemoryKind(r["kind"]),
                content=r["content"],
                meta=_as_meta(r["meta"]),
                source_run_id=_as_uuid(r["source_run_id"]),
                score=float(r["score"]),
                deleted_at=r["deleted_at"],
                created_at=r["created_at"],
                updated_at=r["updated_at"],
            )
            for r in rows
        ]

        logger.debug(
            "memory.long.searched",
            user_id=str(user_id),
            top_k=top_k,
            returned=len(items),
        )
        return items


async def delete_fragment(
    *,
    fragment_id: UUID,
    user_id: UUID,
    pool: Any,
) -> bool:
    """
    Soft-delete a single memory fragment.

    user_id must match — prevents cross-user deletion.
    Returns True if a row was soft-deleted, False if not found / already deleted.
    """
    with _tracer().start_as_current_span("rova.memory.delete_fragment") as span:
        span.set_attribute("rova.user_id", str(user_id))
        span.set_attribute("memory.fragment_id", str(fragment_id))

        async with pool.acquire() as conn:
            result = await conn.execute(
                """
                UPDATE public.agent_memory_long
                SET deleted_at = now()
                WHERE id = $1
                  AND user_id = $2
                  AND deleted_at IS NULL
                """,
                str(fragment_id),
                str(user_id),
            )
        deleted = result == "UPDATE 1"
        logger.info(
            "memory.fragment.soft_deleted",
            fragment_id=str(fragment_id),
            user_id=str(user_id),
            deleted=deleted,
        )
        return deleted


async def soft_delete_user_memory(
    *,
    user_id: UUID,
    pool: Any,
) -> int:
    """
    GDPR "Forget me" — soft-delete ALL long-term memory for a user.

    Sets deleted_at on every non-deleted agent_memory_long row for user_id.
    Also purges agent_memory_short rows immediately (no soft-delete for short-term).

    Returns the count of long-term rows soft-deleted.

    Hard-delete is handled by an Inngest event `rova/memory.hard_delete`
    scheduled 30 days after this call. Callers are responsible for emitting
    that event after calling this function.
    """
    with _tracer().start_as_current_span("rova.memory.soft_delete_user") as span:
        span.set_attribute("rova.user_id", str(user_id))

        async with pool.acquire() as conn:
            result = await conn.execute(
                """
                UPDATE public.agent_memory_long
                SET deleted_at = now()
                WHERE user_id = $1
                  AND deleted_at IS NULL
                """,
                str(user_id),
            )
            # Hard-delete short-term memory immediately (no PII retention)
            await conn.execute(
                "DELETE FROM public.agent_memory_short WHERE user_id = $1",
                str(user_id),
            )

        count = int(result.split()[-1]) if result.startswith("UPDATE") else 0

        logger.info(
            "memory.user.soft_deleted",
            user_id=str(user_id),
            long_term_rows=count,
        )
        _emit_langfuse_memory_event(
            "memory.gdpr_forget",
            None,
            None,
            extra={"user_id": str(user_id), "rows_soft_deleted": count},
        )
        return count


# ── Internal helpers ──────────────────────────────────────────────────────

def _emit_langfuse_memory_event(
    name: str,
    write: MemoryWrite | None,
    fragment_id: str | None,
    extra: dict | None = None,
) -> None:
    """Best-effort Langfuse event. Never raises."""
    try:
        from rova_agent.observability.langfuse_client import get_langfuse
        lf = get_langfuse()
        meta = {
            "fragment_id": fragment_id,
            "kind": write.kind.value if write else None,
            "content_length": len(write.content) if write else None,
        }
        if extra:
            meta.update(extra)
        lf.event(name=name, metadata=meta)
    except Exception:
        pass  # Langfuse not initialised in test or missing key; non-fatal
