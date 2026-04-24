"""
Agno MemoryDb adapter bridging our agent_memory_long pgvector store.

Per ADR-005:
- Agno's `agno_memories` table (agno_sessions schema) handles Agno-native
  short-term topic extraction. We do NOT query it here.
- Our `agent_memory_long` table (public schema) handles semantic long-term
  retrieval. This adapter surfaces it to Agno's memory interface.

Usage:
    adapter = AgnoMemoryAdapter(pool=pool, user_id=user_id)
    agent = Agent(
        memory=adapter,
        enable_user_memories=True,
        add_memory_references=True,
    )

Isolation: the adapter is scoped to a single user_id at construction time.
It NEVER queries across users; search always pre-filters by self.user_id.

Agno MemoryDb interface (agno.memory.db.MemoryDb, April 2026):
    create()                         — ensure table exists (no-op: migrations own DDL)
    memory_exists(memory: Memory)    — check if a memory is already stored
    upsert_memory(memory: Memory)    — store a memory (we write to agent_memory_long)
    delete_memory(id: str)           — soft-delete (calls store.delete_fragment)
    get_user_memories(user_id: str)  — semantic search using current context
    clear()                          — soft_delete_user_memory (GDPR)

Note: Agno's Memory object has fields: id, memory, topics, input, user_id, agent_id.
We map: memory→content, topics→meta["topics"].
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

import structlog

from rova_agent.memory.schema import MemoryKind, MemoryWrite
from rova_agent.memory import store

logger = structlog.get_logger(__name__)

# Agno Memory namedtuple-like object shape (we duck-type; don't import agno here
# to avoid making the memory module depend on agno at the module level).
# Fields we read: .id, .memory (text), .topics (list[str]|None), .user_id


class AgnoMemoryAdapter:
    """
    Implements Agno's MemoryDb protocol backed by our pgvector store.

    Agents constructed with this adapter see unified long-term memory
    retrieved by semantic similarity to the current conversation context.

    This class does NOT touch agno_sessions.agno_memories — that table
    is for Agno's own topic-extraction memory. Both stores are complementary;
    the agent sees both via Agno's built-in retrieval + our injected references.
    """

    def __init__(self, *, pool: Any, user_id: UUID) -> None:
        self._pool = pool
        self._user_id = user_id

    # ── MemoryDb protocol ────────────────────────────────────────────────

    def create(self) -> None:
        """No-op: migrations own DDL. Called by Agno at agent init."""
        pass

    def memory_exists(self, memory: Any) -> bool:
        """
        Agno calls this before upsert. We always return False (append-only).
        Corrections must not overwrite existing fragments.
        """
        return False

    def upsert_memory(self, memory: Any) -> None:
        """
        Write an Agno Memory object to agent_memory_long.

        Called by Agno's internal memory extraction pipeline.
        We classify as kind=fact (Agno's topic-extracted memories are factual).
        Runs synchronously via asyncio.run_coroutine_threadsafe because Agno
        storage calls are sync (issue #3125).
        """
        import asyncio

        write = MemoryWrite(
            user_id=self._user_id,
            kind=MemoryKind.fact,
            content=getattr(memory, "memory", str(memory)),
            meta={
                "topics": getattr(memory, "topics", []) or [],
                "agno_memory_id": getattr(memory, "id", None),
                "source": "agno_memory_extraction",
            },
        )

        try:
            loop = asyncio.get_event_loop()
            if loop.is_running():
                # We're inside an async context; schedule as a task
                import concurrent.futures
                future: concurrent.futures.Future = concurrent.futures.Future()

                async def _run():
                    try:
                        result = await store.write_long(write, pool=self._pool)
                        future.set_result(result)
                    except Exception as exc:
                        future.set_exception(exc)

                loop.create_task(_run())
                # Don't wait — fire-and-forget from Agno's sync call
            else:
                loop.run_until_complete(store.write_long(write, pool=self._pool))
        except Exception as exc:
            logger.warning("agno_adapter.upsert_memory.failed", error=str(exc))

    def delete_memory(self, memory_id: str) -> None:
        """Soft-delete a fragment by ID."""
        import asyncio

        try:
            fragment_id = UUID(memory_id)
        except (ValueError, AttributeError):
            logger.warning("agno_adapter.delete_memory.invalid_id", id=memory_id)
            return

        async def _delete():
            await store.delete_fragment(
                fragment_id=fragment_id,
                user_id=self._user_id,
                pool=self._pool,
            )

        try:
            loop = asyncio.get_event_loop()
            if loop.is_running():
                loop.create_task(_delete())
            else:
                loop.run_until_complete(_delete())
        except Exception as exc:
            logger.warning("agno_adapter.delete_memory.failed", error=str(exc))

    def get_user_memories(self, user_id: str) -> list[Any]:
        """
        Retrieve top-k memories for a user. Agno calls this to build context.

        We IGNORE the caller-supplied user_id and always use self._user_id
        (cross-user leak prevention per PRINCIPLES.md).

        Returns a list of dicts that Agno can serialise into prompt context.
        Synchronous wrapper around async search_long.
        """
        import asyncio

        if user_id != str(self._user_id):
            logger.warning(
                "agno_adapter.get_user_memories.user_mismatch",
                requested=user_id,
                enforced=str(self._user_id),
            )
            # Still enforce self._user_id

        async def _search():
            return await store.search_long(
                user_id=self._user_id,
                query="general context preferences and lessons",
                pool=self._pool,
                top_k=10,
            )

        try:
            loop = asyncio.get_event_loop()
            if loop.is_running():
                # In a fully async environment, prefer get_memories_async
                return []
            items = loop.run_until_complete(_search())
        except Exception as exc:
            logger.warning("agno_adapter.get_user_memories.failed", error=str(exc))
            return []

        return [
            {
                "id": str(item.id),
                "memory": item.content,
                "topics": item.meta.get("topics", []),
                "kind": item.kind.value,
                "score": item.score,
                "created_at": item.created_at.isoformat() if item.created_at else None,
            }
            for item in items
        ]

    async def get_memories_async(
        self,
        *,
        query: str,
        top_k: int = 10,
        kinds: list[MemoryKind] | None = None,
    ) -> list[dict]:
        """
        Async variant for use in async agent contexts.

        Call this directly from tools or async adapters; use get_user_memories
        only when inside Agno's sync interface contract.
        """
        items = await store.search_long(
            user_id=self._user_id,
            query=query,
            pool=self._pool,
            top_k=top_k,
            kinds=kinds,
        )
        return [
            {
                "id": str(item.id),
                "memory": item.content,
                "topics": item.meta.get("topics", []),
                "kind": item.kind.value,
                "score": item.score,
            }
            for item in items
        ]

    def clear(self) -> None:
        """GDPR: soft-delete all memory for this user."""
        import asyncio

        async def _clear():
            await store.soft_delete_user_memory(
                user_id=self._user_id,
                pool=self._pool,
            )

        try:
            loop = asyncio.get_event_loop()
            if loop.is_running():
                loop.create_task(_clear())
            else:
                loop.run_until_complete(_clear())
        except Exception as exc:
            logger.warning("agno_adapter.clear.failed", error=str(exc))
