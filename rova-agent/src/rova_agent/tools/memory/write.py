"""
rova_agent.tools.memory.write — MemoryWriteTool (B4).

Inserts a new memory into agent_memory_long with a 1536-dim embedding.
Embedding via rova_agent.embeddings (text-embedding-3-small, LangChain).
Usage cost logged to usage_events (category=embedding, role=rova-classify).

RLS: user_id-scoped (auth.uid() = user_id enforced by migration 007 policy).

Note: DB column is 'meta' (migration 007); tool arg is 'metadata' for API consistency.
      kind defaults to 'observation' — valid enum value added in migration 027.
"""

from __future__ import annotations

import json
import uuid
from typing import Any, Literal, Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

# Top-level imports so tests can patch these names at the module level
from rova_agent.embeddings import embed  # noqa: F401 — patched in tests
from rova_agent.db import get_pool  # noqa: F401 — patched in tests

logger = structlog.get_logger(__name__)

_VALID_KINDS = (
    "brand_voice",
    "correction",
    "lesson",
    "observation",
    "outcome",
    "preference",
    "fact",
)


class MemoryWriteArgs(BaseModel):
    """Validated args for memory_write."""

    content: str = Field(..., description="Memory content to store (human-readable summary).")
    user_id: str = Field(..., description="Rova user UUID (scopes the memory to this user).")
    metadata: dict = Field(
        default_factory=dict,
        description="Structured metadata (goal_id, source_run_id, platform, etc.).",
    )
    kind: str = Field(
        default="observation",
        description=(
            "Memory kind: brand_voice | correction | lesson | observation | "
            "outcome | preference | fact"
        ),
    )


class MemoryWriteTool(BaseTool):
    """
    Write a new memory to the user's long-term memory store.

    Embeds the content with text-embedding-3-small (1536-dim) and inserts a row
    into agent_memory_long. Usage cost is logged to usage_events.
    Returns JSON {id} of the inserted row.
    """

    name: str = "memory_write"
    description: str = (
        "Store new information in the user's long-term memory. "
        "Embedds the content for future semantic search. "
        "Returns {id} of the created memory row."
    )
    args_schema: Type[BaseModel] = MemoryWriteArgs

    category: str = "memory"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> str:
        raise NotImplementedError("MemoryWriteTool is async-only; use ainvoke.")

    async def _arun(
        self,
        content: str,
        user_id: str,
        metadata: dict | None = None,
        kind: str = "observation",
        **kwargs: Any,
    ) -> str:
        if metadata is None:
            metadata = {}

        # Reject obviously-bogus user_id values that LLMs hallucinate when they
        # see a `user_id` arg in the tool schema. Without this guard a real run
        # produces hundreds of memory_write.db_error rows that drown signal.
        try:
            uuid.UUID(user_id)
        except (ValueError, TypeError, AttributeError):
            logger.warning("memory_write.invalid_user_id", user_id=str(user_id)[:50])
            return json.dumps({
                "error": "memory_write requires a valid UUID user_id; "
                          "the LLM should not invent one — pass the agent's user_id from state",
            })

        # Validate kind against enum
        if kind not in _VALID_KINDS:
            return json.dumps(
                {
                    "error": (
                        f"Invalid kind {kind!r}. Must be one of: "
                        + ", ".join(_VALID_KINDS)
                    )
                }
            )

        try:
            vector = await embed(content)
        except ValueError as exc:
            logger.warning("memory_write.embed_failed", error=str(exc))
            return json.dumps({"error": str(exc)})
        except Exception as exc:
            logger.error("memory_write.embed_error", error=str(exc))
            return json.dumps({"error": f"Embedding failed: {exc}"})

        # Format vector for pgvector
        vector_str = "[" + ",".join(str(v) for v in vector) + "]"
        memory_id = str(uuid.uuid4())
        meta_json = json.dumps(metadata)

        try:
            pool = await get_pool()  # type: ignore[misc]
            async with pool.acquire() as conn:
                async with conn.transaction():
                    row = await conn.fetchrow(
                        """
                        INSERT INTO agent_memory_long
                            (id, user_id, kind, content, embedding, meta, created_at, updated_at)
                        VALUES
                            ($1::uuid, $2::uuid, $3::memory_kind, $4, $5::vector, $6::jsonb,
                             now(), now())
                        RETURNING id
                        """,
                        memory_id,
                        user_id,
                        kind,
                        content,
                        vector_str,
                        meta_json,
                    )
                    inserted_id = str(row["id"]) if row else memory_id
        except Exception as exc:
            logger.error("memory_write.db_error", error=str(exc))
            return json.dumps({"error": f"DB insert failed: {exc}"})

        # Log embedding usage to usage_events (best-effort)
        await _record_embedding_usage(user_id=user_id, content=content)

        logger.info(
            "memory_write.done",
            memory_id=inserted_id,
            user_id=user_id,
            kind=kind,
            content_length=len(content),
        )
        return json.dumps({"id": inserted_id})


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
        logger.warning("memory_write.cost_record_failed", error=str(exc))
