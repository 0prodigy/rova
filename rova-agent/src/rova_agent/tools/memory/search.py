"""
rova_agent.tools.memory.search — MemorySearchTool (B4).

Semantic search over agent_memory_long using pgvector cosine similarity.
Embedding via rova_agent.embeddings (text-embedding-3-small, 1536-dim).
RLS: user_id-scoped (auth.uid() = user_id enforced by migration 007 policy).

Returns JSON-stringified list of {content, metadata, similarity}.

Note: The DB column for structured metadata is named 'meta' (migration 007).
      The tool exposes it as 'metadata' for API consistency.
      The 'kind' column returns the memory_kind enum value as a string.
"""

from __future__ import annotations

import json
from typing import Any, Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

# Top-level imports so tests can patch these names on the module
from rova_agent.embeddings import embed  # noqa: F401 — patched in tests
from rova_agent.db import get_pool  # noqa: F401 — patched in tests

logger = structlog.get_logger(__name__)


class MemorySearchArgs(BaseModel):
    """Validated args for memory_search."""

    query: str = Field(..., description="Natural-language query to search memories.")
    user_id: str = Field(..., description="Rova user UUID (scopes the search to this user).")
    limit: int = Field(default=5, ge=1, le=20, description="Max results to return (1–20).")
    min_similarity: float = Field(
        default=0.7,
        ge=0.0,
        le=1.0,
        description="Minimum cosine similarity threshold (0.0–1.0).",
    )


class MemorySearchTool(BaseTool):
    """
    Search long-term user memory using pgvector cosine similarity.

    Embeds the query with text-embedding-3-small (1536-dim) and retrieves
    the most similar memories from agent_memory_long for the given user.
    Returns a JSON list of {content, metadata, similarity, kind}.
    """

    name: str = "memory_search"
    description: str = (
        "Search the user's long-term memory for content semantically similar to the query. "
        "Returns a JSON list of {content, metadata, similarity, kind} sorted by relevance. "
        "Use this before writing new memories to avoid duplicates."
    )
    args_schema: Type[BaseModel] = MemorySearchArgs

    category: str = "memory"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> str:
        raise NotImplementedError("MemorySearchTool is async-only; use ainvoke.")

    async def _arun(
        self,
        query: str,
        user_id: str,
        limit: int = 5,
        min_similarity: float = 0.7,
        **kwargs: Any,
    ) -> str:
        try:
            vector = await embed(query)
        except ValueError as exc:
            # OPENAI_API_KEY missing or embedding failed
            logger.warning("memory_search.embed_failed", error=str(exc))
            return json.dumps({"error": str(exc)})
        except Exception as exc:
            logger.error("memory_search.embed_error", error=str(exc))
            return json.dumps({"error": f"Embedding failed: {exc}"})

        # Format vector for pgvector: '[0.1,0.2,...]'
        vector_str = "[" + ",".join(str(v) for v in vector) + "]"

        try:
            pool = await get_pool()  # type: ignore[misc]
            async with pool.acquire() as conn:
                rows = await conn.fetch(
                    """
                    SELECT
                        content,
                        meta AS metadata,
                        kind::text AS kind,
                        1 - (embedding <=> $1::vector) AS similarity
                    FROM agent_memory_long
                    WHERE user_id = $2::uuid
                      AND deleted_at IS NULL
                      AND embedding IS NOT NULL
                    ORDER BY embedding <=> $1::vector
                    LIMIT $3
                    """,
                    vector_str,
                    user_id,
                    limit,
                )
        except Exception as exc:
            logger.error("memory_search.db_error", error=str(exc))
            return json.dumps({"error": f"DB query failed: {exc}"})

        results = []
        for row in rows:
            similarity = float(row["similarity"])
            if similarity < min_similarity:
                continue
            results.append(
                {
                    "content": row["content"],
                    "metadata": dict(row["metadata"]) if row["metadata"] else {},
                    "kind": row["kind"],
                    "similarity": round(similarity, 4),
                }
            )

        # Log embedding usage (best-effort)
        await _record_embedding_usage(user_id=user_id, content=query)

        logger.info(
            "memory_search.done",
            user_id=user_id,
            query_length=len(query),
            returned=len(results),
        )
        return json.dumps(results)


async def _record_embedding_usage(*, user_id: str, content: str) -> None:
    """Log embedding cost to usage_events. Best-effort — non-blocking."""
    try:
        from rova_agent.observability.cost import record_usage

        pool = await get_pool()  # type: ignore[misc]
        # text-embedding-3-small pricing: ~$0.02 per 1M tokens
        # Approximate: 1 token ≈ 4 chars
        prompt_tokens = max(1, len(content) // 4)
        await record_usage(
            user_id=user_id,
            model="text-embedding-3-small",
            provider="openai",
            prompt_tokens=prompt_tokens,
            completion_tokens=0,
            category="embedding",
            pool=pool,
        )
    except Exception as exc:
        logger.warning("memory_search.cost_record_failed", error=str(exc))
