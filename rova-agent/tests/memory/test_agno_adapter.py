"""
AgnoMemoryAdapter tests — no DB required.

Contract:
  - upsert_memory writes kind=fact fragment to store.write_long.
  - delete_memory calls store.delete_fragment with correct user_id.
  - get_user_memories ALWAYS enforces self._user_id (ignores caller-supplied user_id).
  - clear() calls soft_delete_user_memory for the adapter's user.
  - memory_exists always returns False (append-only).
"""

from __future__ import annotations

import uuid
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import UUID

import pytest

from rova_agent.memory.agno_adapter import AgnoMemoryAdapter
from rova_agent.memory.schema import MemoryKind


def _make_adapter(user_id: UUID) -> AgnoMemoryAdapter:
    return AgnoMemoryAdapter(pool=MagicMock(), user_id=user_id)


def test_memory_exists_always_false():
    """append-only: memory_exists must always return False."""
    adapter = _make_adapter(UUID(str(uuid.uuid4())))
    result = adapter.memory_exists(MagicMock(id="some-id", memory="some content"))
    assert result is False


def test_create_is_noop():
    """create() must not raise and must be a no-op."""
    adapter = _make_adapter(UUID(str(uuid.uuid4())))
    adapter.create()  # should not raise


@pytest.mark.asyncio
async def test_get_memories_async_enforces_user_id():
    """
    get_memories_async must pre-filter by self._user_id.
    Verify that store.search_long is called with the correct user_id.
    """
    user_id = UUID(str(uuid.uuid4()))
    adapter = _make_adapter(user_id)

    mock_items = []
    with patch("rova_agent.memory.store.search_long", new_callable=AsyncMock) as mock_search:
        mock_search.return_value = mock_items
        results = await adapter.get_memories_async(query="LinkedIn tips", top_k=5)

    # Verify user_id passed to search_long matches the adapter's user_id
    call_kwargs = mock_search.call_args[1]
    assert call_kwargs["user_id"] == user_id, (
        f"Expected user_id={user_id}, got {call_kwargs['user_id']}"
    )


@pytest.mark.asyncio
async def test_get_user_memories_ignores_caller_user_id(caplog):
    """
    get_user_memories(user_id=X) must use self._user_id, not X.
    A warning must be logged when they differ.
    """
    real_user_id = UUID(str(uuid.uuid4()))
    attacker_user_id = str(uuid.uuid4())
    adapter = _make_adapter(real_user_id)

    import logging
    import structlog

    with patch("rova_agent.memory.store.search_long", new_callable=AsyncMock) as mock_search:
        mock_search.return_value = []

        # Call with a different user_id (simulates a tampered caller)
        with caplog.at_level(logging.WARNING):
            results = adapter.get_user_memories(attacker_user_id)

    # No exception; returns empty (since loop.is_running() in test = asyncio)
    assert isinstance(results, list)
    # Warning should have been logged
    assert any("user_mismatch" in r.message or "mismatch" in r.message.lower()
               for r in caplog.records), "Expected cross-user warning log"
