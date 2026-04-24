"""
pgvector round-trip test: write fragments → similarity search → verify top-k.

Skipped gracefully if no live DB is available (RUN_DB_TESTS env var not set).

Round-trip contract:
  - Write 5 lesson fragments with distinct topics.
  - Search for a query closely related to 3 of them.
  - Assert top-3 results contain the expected fragments (by content substring).
  - Write a 6th fragment, soft-delete it, assert it does NOT appear in search.
"""

from __future__ import annotations

import os
import uuid
from uuid import UUID

import pytest

_SKIP_REASON = (
    "No live Postgres DB available. Set RUN_DB_TESTS=1 and INTEGRATION_DB_URL "
    "to run memory round-trip tests."
)

_HAS_DB = bool(os.environ.get("RUN_DB_TESTS") or os.environ.get("INTEGRATION_DB_URL"))


@pytest.mark.asyncio
@pytest.mark.skipif(not _HAS_DB, reason=_SKIP_REASON)
async def test_memory_roundtrip_write_search():
    """Write 5 lessons, search related query, top-3 contain expected ones."""
    import asyncpg
    from rova_agent.db import _init_connection
    from rova_agent.memory.schema import MemoryKind, MemoryWrite
    from rova_agent.memory import store

    db_url = os.environ.get("INTEGRATION_DB_URL", os.environ["SUPABASE_DB_URL"])
    pool = await asyncpg.create_pool(dsn=db_url, min_size=1, max_size=2, init=_init_connection)

    user_id = UUID(str(uuid.uuid4()))  # fresh user per test run

    # 5 lessons: 3 about LinkedIn outreach timing, 2 about unrelated topics
    linkedin_contents = [
        "Send LinkedIn connection requests Tuesday-Thursday 9-11 AM for best acceptance rate.",
        "Personalised connection notes referencing shared groups doubled acceptance rate.",
        "Follow-up message sent 3 days after acceptance gets 40% reply rate.",
    ]
    other_contents = [
        "Instagram Reels under 15 seconds perform best for discovery.",
        "Use 5-7 hashtags per Instagram post for optimal reach.",
    ]

    all_ids: list[UUID] = []
    for content in linkedin_contents + other_contents:
        fid = await store.write_long(
            MemoryWrite(user_id=user_id, kind=MemoryKind.lesson, content=content),
            pool=pool,
        )
        all_ids.append(fid)

    # Search for LinkedIn-related query
    results = await store.search_long(
        user_id=user_id,
        query="best time to send LinkedIn connection requests",
        pool=pool,
        top_k=3,
    )

    assert len(results) == 3, f"Expected 3 results, got {len(results)}"

    # All top-3 should be LinkedIn-related
    contents_returned = [r.content for r in results]
    for linkedin_content in linkedin_contents:
        assert any(
            linkedin_content in c or c in linkedin_content for c in contents_returned
        ), f"Expected '{linkedin_content[:40]}...' in top-3 results"

    # Verify scores are valid cosine similarities (0 < score <= 1)
    for item in results:
        assert item.score is not None
        assert 0.0 < item.score <= 1.0, f"Score out of range: {item.score}"

    await pool.close()


@pytest.mark.asyncio
@pytest.mark.skipif(not _HAS_DB, reason=_SKIP_REASON)
async def test_soft_delete_excluded_from_search():
    """Soft-deleted fragment must not appear in similarity search results."""
    import asyncpg
    from rova_agent.db import _init_connection
    from rova_agent.memory.schema import MemoryKind, MemoryWrite
    from rova_agent.memory import store

    db_url = os.environ.get("INTEGRATION_DB_URL", os.environ["SUPABASE_DB_URL"])
    pool = await asyncpg.create_pool(dsn=db_url, min_size=1, max_size=2, init=_init_connection)

    user_id = UUID(str(uuid.uuid4()))

    # Write a fragment and soft-delete it
    fid = await store.write_long(
        MemoryWrite(
            user_id=user_id,
            kind=MemoryKind.lesson,
            content="This highly specific LinkedIn content should not appear after deletion.",
        ),
        pool=pool,
    )

    deleted = await store.delete_fragment(fragment_id=fid, user_id=user_id, pool=pool)
    assert deleted, "Expected soft-delete to succeed"

    results = await store.search_long(
        user_id=user_id,
        query="LinkedIn content deletion test",
        pool=pool,
        top_k=5,
    )
    result_ids = [r.id for r in results]
    assert fid not in result_ids, "Soft-deleted fragment must not appear in search"

    await pool.close()


@pytest.mark.asyncio
@pytest.mark.skipif(not _HAS_DB, reason=_SKIP_REASON)
async def test_gdpr_soft_delete_user_memory():
    """soft_delete_user_memory must remove all user fragments from search."""
    import asyncpg
    from rova_agent.db import _init_connection
    from rova_agent.memory.schema import MemoryKind, MemoryWrite
    from rova_agent.memory import store

    db_url = os.environ.get("INTEGRATION_DB_URL", os.environ["SUPABASE_DB_URL"])
    pool = await asyncpg.create_pool(dsn=db_url, min_size=1, max_size=2, init=_init_connection)

    user_id = UUID(str(uuid.uuid4()))

    # Write 3 fragments
    for i in range(3):
        await store.write_long(
            MemoryWrite(
                user_id=user_id,
                kind=MemoryKind.fact,
                content=f"User fact number {i} for GDPR test.",
            ),
            pool=pool,
        )

    # Confirm they appear in search
    before = await store.search_long(
        user_id=user_id,
        query="user fact GDPR",
        pool=pool,
        top_k=10,
    )
    assert len(before) == 3

    # GDPR forget
    deleted_count = await store.soft_delete_user_memory(user_id=user_id, pool=pool)
    assert deleted_count == 3

    # Confirm they no longer appear
    after = await store.search_long(
        user_id=user_id,
        query="user fact GDPR",
        pool=pool,
        top_k=10,
    )
    assert len(after) == 0, f"Expected 0 results after GDPR delete, got {len(after)}"

    await pool.close()


@pytest.mark.asyncio
@pytest.mark.skipif(not _HAS_DB, reason=_SKIP_REASON)
async def test_cross_user_isolation():
    """Search for user_a must never return user_b fragments, even with identical content."""
    import asyncpg
    from rova_agent.db import _init_connection
    from rova_agent.memory.schema import MemoryKind, MemoryWrite
    from rova_agent.memory import store

    db_url = os.environ.get("INTEGRATION_DB_URL", os.environ["SUPABASE_DB_URL"])
    pool = await asyncpg.create_pool(dsn=db_url, min_size=1, max_size=2, init=_init_connection)

    user_a = UUID(str(uuid.uuid4()))
    user_b = UUID(str(uuid.uuid4()))

    shared_content = "Identical content written by both users for isolation test."

    await store.write_long(
        MemoryWrite(user_id=user_a, kind=MemoryKind.fact, content=shared_content),
        pool=pool,
    )
    await store.write_long(
        MemoryWrite(user_id=user_b, kind=MemoryKind.fact, content=shared_content),
        pool=pool,
    )

    results_a = await store.search_long(
        user_id=user_a,
        query=shared_content,
        pool=pool,
        top_k=10,
    )
    for item in results_a:
        assert item.user_id == user_a, f"Cross-user leak: got user_id={item.user_id}, expected {user_a}"

    results_b = await store.search_long(
        user_id=user_b,
        query=shared_content,
        pool=pool,
        top_k=10,
    )
    for item in results_b:
        assert item.user_id == user_b, f"Cross-user leak: got user_id={item.user_id}, expected {user_b}"

    await pool.close()
