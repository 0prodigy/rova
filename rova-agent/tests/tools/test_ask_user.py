"""
Unit tests for the ask_user tool (T-W5-02).

Covers:
  1. ask_user inserts a row with status=pending.
  2. A second call with the same (run_id, tick, node_id) returns the
     existing row's id (idempotency via UNIQUE idempotency_key).
  3. After a simulated answer event, ask_user (called again with same
     idem_key) returns status='answered' + the answer_value.
  4. fetch_question_answer returns expired status after mark_question_expired.
  5. Guardrails: >500 char question raises ValueError; >4 options raises.

These tests require a running Supabase-compatible Postgres with the
agent_questions table created (migration 021). They are skipped if
SUPABASE_DB_URL is not set in the environment.
"""

from __future__ import annotations

import os
import uuid

import pytest
import pytest_asyncio

# Skip whole module unless a REAL Supabase DB URL is provided (the conftest
# sets a placeholder value; the tests below need a reachable DB).
_REAL_DB = os.getenv("SUPABASE_DB_URL", "").startswith("postgres") and (
    "localhost" not in os.getenv("SUPABASE_DB_URL", "")
    or os.getenv("RUN_DB_TESTS") == "1"
)
pytestmark = pytest.mark.skipif(
    not _REAL_DB,
    reason="Real SUPABASE_DB_URL not set (or RUN_DB_TESTS!=1); skipping DB-backed ask_user tests",
)


@pytest_asyncio.fixture
async def db_pool():
    """Async asyncpg pool bound to the test database."""
    from rova_agent.db import create_pool, close_pool

    pool = await create_pool()
    try:
        yield pool
    finally:
        await close_pool()


@pytest_asyncio.fixture
async def seeded_run(db_pool):
    """Create a minimal agent_runs row for FK integrity."""
    run_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())
    # Upsert a profile so FK succeeds on agent_questions.user_id
    async with db_pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO profiles (id, display_name, onboarding_complete)
            VALUES ($1::uuid, 'Test User', false)
            ON CONFLICT (id) DO NOTHING
            """,
            user_id,
        )
        await conn.execute(
            """
            INSERT INTO agent_runs
                (id, user_id, goal, status, params, accounts, tick)
            VALUES
                ($1::uuid, $2::uuid, 'user_defined', 'running', '{}'::jsonb, '{}'::jsonb, 0)
            ON CONFLICT (id) DO NOTHING
            """,
            run_id,
            user_id,
        )
    yield {"run_id": run_id, "user_id": user_id}
    # Cleanup (CASCADE handles agent_questions rows)
    async with db_pool.acquire() as conn:
        await conn.execute(
            "DELETE FROM agent_runs WHERE id = $1::uuid", run_id
        )


@pytest.mark.asyncio
async def test_ask_user_inserts_pending_row(seeded_run, db_pool):
    from rova_agent.tools.questions import ask_user
    from rova_agent.tools.common import set_run_context

    set_run_context(run_id=seeded_run["run_id"], user_id=seeded_run["user_id"])
    result = await ask_user(
        run_id=seeded_run["run_id"],
        user_id=seeded_run["user_id"],
        tick=0,
        node_id="test.node",
        question_text="Do you want to proceed?",
        options=[{"value": "yes", "label": "Yes"}],
    )
    assert result["status"] == "pending"
    qid = result["question_id"]

    async with db_pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT status, question_text FROM agent_questions WHERE id = $1::uuid",
            qid,
        )
    assert row is not None
    assert row["status"] == "pending"
    assert row["question_text"] == "Do you want to proceed?"


@pytest.mark.asyncio
async def test_ask_user_idempotent_on_replay(seeded_run):
    from rova_agent.tools.questions import ask_user
    from rova_agent.tools.common import set_run_context

    set_run_context(run_id=seeded_run["run_id"], user_id=seeded_run["user_id"])

    # First call — inserts
    first = await ask_user(
        run_id=seeded_run["run_id"],
        user_id=seeded_run["user_id"],
        tick=0,
        node_id="replay.node",
        question_text="Same question",
    )
    # Second call with same idem_key — must return same question_id
    second = await ask_user(
        run_id=seeded_run["run_id"],
        user_id=seeded_run["user_id"],
        tick=0,
        node_id="replay.node",
        question_text="Same question",
    )
    assert first["question_id"] == second["question_id"]
    assert first["idempotency_key"] == second["idempotency_key"]


@pytest.mark.asyncio
async def test_ask_user_returns_answer_on_idempotent_replay(seeded_run, db_pool):
    """After the answer lands in the DB, an idempotent replay sees it."""
    from rova_agent.tools.questions import ask_user
    from rova_agent.tools.common import set_run_context

    set_run_context(run_id=seeded_run["run_id"], user_id=seeded_run["user_id"])

    first = await ask_user(
        run_id=seeded_run["run_id"],
        user_id=seeded_run["user_id"],
        tick=0,
        node_id="answered.node",
        question_text="Pick one",
        options=[
            {"value": "a", "label": "A"},
            {"value": "b", "label": "B"},
        ],
    )
    qid = first["question_id"]

    # Simulate an answer landing (done by the Next.js API in production)
    async with db_pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE agent_questions
               SET status='answered',
                   answer_value='a',
                   answer_note='Looks good',
                   answered_at=now()
             WHERE id=$1::uuid
            """,
            qid,
        )

    # Replay — tool should return the answered state
    replay = await ask_user(
        run_id=seeded_run["run_id"],
        user_id=seeded_run["user_id"],
        tick=0,
        node_id="answered.node",
        question_text="Pick one",
        options=[
            {"value": "a", "label": "A"},
            {"value": "b", "label": "B"},
        ],
    )
    assert replay["question_id"] == qid
    assert replay["status"] == "answered"
    assert replay.get("answer_value") == "a"
    assert replay.get("answer_note") == "Looks good"


@pytest.mark.asyncio
async def test_mark_expired_updates_status(seeded_run, db_pool):
    from rova_agent.tools.questions import (
        ask_user,
        mark_question_expired,
        fetch_question_answer,
    )
    from rova_agent.tools.common import set_run_context

    set_run_context(run_id=seeded_run["run_id"], user_id=seeded_run["user_id"])

    r = await ask_user(
        run_id=seeded_run["run_id"],
        user_id=seeded_run["user_id"],
        tick=0,
        node_id="expire.node",
        question_text="Will expire",
    )
    qid = r["question_id"]

    await mark_question_expired(qid)
    state = await fetch_question_answer(qid)
    assert state is not None
    assert state["status"] == "expired"


@pytest.mark.asyncio
async def test_guardrail_question_too_long(seeded_run):
    from rova_agent.tools.questions import ask_user
    from rova_agent.tools.common import set_run_context

    set_run_context(run_id=seeded_run["run_id"], user_id=seeded_run["user_id"])

    with pytest.raises(ValueError, match="500"):
        await ask_user(
            run_id=seeded_run["run_id"],
            user_id=seeded_run["user_id"],
            tick=0,
            node_id="guard.long",
            question_text="x" * 501,
        )


@pytest.mark.asyncio
async def test_guardrail_too_many_options(seeded_run):
    from rova_agent.tools.questions import ask_user
    from rova_agent.tools.common import set_run_context

    set_run_context(run_id=seeded_run["run_id"], user_id=seeded_run["user_id"])

    with pytest.raises(ValueError, match="options"):
        await ask_user(
            run_id=seeded_run["run_id"],
            user_id=seeded_run["user_id"],
            tick=0,
            node_id="guard.opts",
            question_text="too many options",
            options=[
                {"value": "a", "label": "A"},
                {"value": "b", "label": "B"},
                {"value": "c", "label": "C"},
                {"value": "d", "label": "D"},
                {"value": "e", "label": "E"},
            ],
        )
