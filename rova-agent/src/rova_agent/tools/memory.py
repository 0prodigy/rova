"""
Tools: memory_read, memory_write

Reads/writes the agent_memory_long table (pgvector, 768 dims).
Embeddings generated via Gemini embedding-001.

Per agno-production-patterns-2026.md §4:
  Long-term = our agent_memory_long pgvector table.
  Short-term = Agno's session message history (in agno_sessions.memory).

GDPR note (PRINCIPLES.md): Memory is append-only, attributable, and
deletable per user. Never mix memory across users (user_id is always
enforced in WHERE clauses).
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any

import httpx
import structlog

from rova_agent.tools.common import TOOL_HOOKS, assert_user_id
from rova_agent.tools.types import MemoryFragment, MemoryWriteResult

try:
    from agno.tools import tool  # type: ignore[import-untyped]
except ImportError:
    def tool(**_kw):  # type: ignore[misc]
        def _decorator(fn):
            return fn
        return _decorator

logger = structlog.get_logger(__name__)

_GEMINI_EMBED_URL = (
    "https://generativelanguage.googleapis.com/v1beta/models/"
    "embedding-001:embedContent"
)
_EMBED_DIMS = 768


# ── Embedding helper ──────────────────────────────────────────────────────


async def _embed_text(text: str, user_id: str) -> list[float]:
    """
    Generate a 768-dim embedding from Gemini embedding-001.
    Records usage to usage_events.
    """
    from rova_agent.settings import get_settings
    settings = get_settings()

    payload = {
        "model": "models/embedding-001",
        "content": {"parts": [{"text": text}]},
        "taskType": "SEMANTIC_SIMILARITY",
    }

    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(
            _GEMINI_EMBED_URL,
            params={"key": settings.GEMINI_API_KEY},
            json=payload,
        )
        resp.raise_for_status()
        data = resp.json()

    embedding: list[float] = data["embedding"]["values"]

    # Record cost (embeddings are cheap; estimate 0 completion tokens)
    from rova_agent.observability.cost import record_usage
    from rova_agent.db import get_pool
    try:
        pool = await get_pool()
    except Exception:
        pool = None

    await record_usage(
        user_id=user_id,
        model="embedding-001",
        provider="google",
        prompt_tokens=max(1, len(text.split())),
        completion_tokens=0,
        category="embedding",
        pool=pool,
    )

    return embedding


def _vector_to_pg(vec: list[float]) -> str:
    """Format a float list as a pgvector literal '[x,y,z]'."""
    return "[" + ",".join(str(v) for v in vec) + "]"


# ── Tool 9: memory_read ───────────────────────────────────────────────────


@tool(
    name="memory_read",
    description=(
        "Similarity search over the user's long-term memory. "
        "Returns the top-k most semantically relevant memory fragments."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def memory_read(
    user_id: str,
    query: str,
    k: int = 5,
) -> list[MemoryFragment]:
    """Search the user's long-term memory for fragments similar to query.

    Args:
        user_id: Rova user id (must match session user_id).
        query: Free-text query for similarity search.
        k: Number of results to return (1-20).

    Returns:
        List of MemoryFragment objects sorted by cosine similarity descending.
    """
    assert_user_id("memory_read", user_id)

    k = max(1, min(k, 20))
    embedding = await _embed_text(query, user_id)
    vec_literal = _vector_to_pg(embedding)

    from rova_agent.db import get_pool
    pool = await get_pool()

    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT
                id::text,
                kind,
                content,
                attribution,
                1 - (embedding <=> $1::vector) AS similarity,
                created_at
            FROM   agent_memory_long
            WHERE  user_id = $2
              AND  embedding IS NOT NULL
            ORDER  BY embedding <=> $1::vector
            LIMIT  $3
            """,
            vec_literal,
            user_id,
            k,
        )

    fragments = [
        MemoryFragment(
            id=r["id"],
            kind=r["kind"],
            content=r["content"],
            attribution=r["attribution"],
            similarity=float(r["similarity"]),
            created_at=r["created_at"],
        )
        for r in rows
    ]

    logger.info("memory_read.done", count=len(fragments), user_id=user_id)
    return fragments


# ── Tool 10: memory_write ─────────────────────────────────────────────────


@tool(
    name="memory_write",
    description=(
        "Insert a new memory fragment into the user's long-term memory. "
        "Generates a Gemini embedding-001 vector and stores it in pgvector."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def memory_write(
    user_id: str,
    kind: str,
    content: str,
    attribution: str,
    embedding_model: str = "gemini",
) -> MemoryWriteResult:
    """Write a memory fragment to the user's long-term memory store.

    Args:
        user_id: Rova user id (must match session user_id).
        kind: Memory kind, e.g. 'recruiter_interaction', 'user_preference', 'outcome'.
        content: Text content of the memory (< 2000 chars recommended).
        attribution: Source identifier, e.g. 'tool:draft_connection_note:run_id:abc'.
        embedding_model: Embedding model to use ('gemini' only for now).

    Returns:
        MemoryWriteResult with the id of the inserted row.
    """
    assert_user_id("memory_write", user_id)

    if embedding_model != "gemini":
        logger.warning(
            "memory_write.unsupported_model",
            model=embedding_model,
            fallback="gemini",
        )
        embedding_model = "gemini"

    embedding = await _embed_text(content, user_id)
    vec_literal = _vector_to_pg(embedding)

    from rova_agent.db import get_pool
    pool = await get_pool()

    mem_id = str(uuid.uuid4())

    async with pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute(
                """
                INSERT INTO agent_memory_long
                    (id, user_id, kind, content, attribution, embedding, created_at)
                VALUES
                    ($1, $2, $3, $4, $5, $6::vector, now())
                """,
                mem_id,
                user_id,
                kind,
                content,
                attribution,
                vec_literal,
            )

    logger.info("memory_write.done", mem_id=mem_id, kind=kind, user_id=user_id)

    return MemoryWriteResult(
        id=mem_id,
        user_id=user_id,
        kind=kind,
        content=content,
        embedding_model=embedding_model,
    )
