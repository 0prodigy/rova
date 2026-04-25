"""
tests/tools/test_hitl.py — T-P1v3-B5 E2E test suite for HITL tools.

Tests:
1. ask_user: inserts agent_questions row + emits rova/run.question_pending
2. record_outcome: inserts agent_observations row + emits rova/run.outcome_recorded
3. request_skill: inserts skill_requests row + emits rova/skill.request
   — asserts the event payload exactly matches the locked B5 contract

Approach:
  - Mock asyncpg pool so no live DB is required.
  - Mock the Inngest client singleton to capture emitted events.
  - For request_skill, perform a byte-for-byte payload assertion.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch, call

import inngest
import pytest
from pydantic import BaseModel

from rova_agent.tools.protocol import ToolResult


# ── Fixtures ─────────────────────────────────────────────────────────────────

RUN_ID = str(uuid.uuid4())
USER_ID = str(uuid.uuid4())
ACTION_ID = str(uuid.uuid4())


def _make_mock_pool(fetchrow_return=None, fetchval_return=0):
    """Return a mock asyncpg pool that satisfies acquire().__aenter__ patterns."""
    mock_conn = AsyncMock()

    # Default fetchrow returns a row with id field
    if fetchrow_return is None:
        fetchrow_return = {"id": str(uuid.uuid4())}

    mock_conn.fetchrow.return_value = fetchrow_return
    mock_conn.fetchval.return_value = fetchval_return
    mock_conn.execute.return_value = None

    # transaction() must return a synchronous context manager (MagicMock)
    # that supports `async with` via __aenter__/__aexit__ as AsyncMocks.
    mock_transaction = MagicMock()
    mock_transaction.__aenter__ = AsyncMock(return_value=None)
    mock_transaction.__aexit__ = AsyncMock(return_value=False)
    # transaction() is a regular (sync) method on asyncpg Connection
    mock_conn.transaction = MagicMock(return_value=mock_transaction)

    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=False)

    return mock_pool, mock_conn


# ── 1. ask_user ───────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_ask_user_inserts_row_and_emits_event():
    """ask_user inserts an agent_questions row and emits rova/run.question_pending."""
    from rova_agent.tools.hitl.ask_user import AskUserTool, AskUserArgs

    question_id = str(uuid.uuid4())
    mock_pool, mock_conn = _make_mock_pool(fetchrow_return={"id": question_id})

    mock_inngest_client = AsyncMock()
    mock_inngest_client.send = AsyncMock(return_value=["evt-id"])

    tool = AskUserTool()
    args = AskUserArgs(
        question="What is your target job title?",
        run_id=RUN_ID,
        user_id=USER_ID,
        options=["Software Engineer", "Staff Engineer"],
        urgency="normal",
    )

    with (
        patch("rova_agent.db.get_pool", new=AsyncMock(return_value=mock_pool)),
        patch("rova_agent.inngest_client.get_client", return_value=mock_inngest_client),
    ):
        result = await tool.invoke(args, run_id=RUN_ID, user_id=USER_ID, action_id=ACTION_ID)

    assert result.ok is True
    assert result.value is not None
    assert "question_id" in result.value
    assert result.value["status"] == "pending"

    # Verify DB insert was called (fetchrow = INSERT ... RETURNING)
    mock_conn.fetchrow.assert_called_once()
    insert_sql = mock_conn.fetchrow.call_args[0][0]
    assert "agent_questions" in insert_sql
    assert "ON CONFLICT" in insert_sql

    # Verify Inngest event was emitted
    mock_inngest_client.send.assert_called_once()
    emitted_event: inngest.Event = mock_inngest_client.send.call_args[0][0]
    assert emitted_event.name == "rova/run.question_pending"
    assert emitted_event.data["run_id"] == RUN_ID
    assert emitted_event.data["user_id"] == USER_ID
    assert "question_id" in emitted_event.data


@pytest.mark.asyncio
async def test_ask_user_validates_question_length():
    """ask_user raises ValueError for question > 500 chars."""
    from rova_agent.tools.hitl.ask_user import AskUserArgs
    import pydantic

    with pytest.raises(pydantic.ValidationError, match="500 chars"):
        AskUserArgs(
            question="x" * 501,
            run_id=RUN_ID,
            user_id=USER_ID,
        )


@pytest.mark.asyncio
async def test_ask_user_validates_options_length():
    """ask_user raises ValueError for options list > 4 items."""
    from rova_agent.tools.hitl.ask_user import AskUserArgs
    import pydantic

    with pytest.raises(pydantic.ValidationError, match="4 items"):
        AskUserArgs(
            question="Choose one",
            run_id=RUN_ID,
            user_id=USER_ID,
            options=["a", "b", "c", "d", "e"],
        )


@pytest.mark.asyncio
async def test_ask_user_inngest_failure_does_not_raise():
    """Inngest emit failure is caught and does not propagate."""
    from rova_agent.tools.hitl.ask_user import AskUserTool, AskUserArgs

    question_id = str(uuid.uuid4())
    mock_pool, mock_conn = _make_mock_pool(fetchrow_return={"id": question_id})

    mock_inngest_client = AsyncMock()
    mock_inngest_client.send = AsyncMock(side_effect=RuntimeError("inngest down"))

    tool = AskUserTool()
    args = AskUserArgs(question="Will this work?", run_id=RUN_ID, user_id=USER_ID)

    with (
        patch("rova_agent.db.get_pool", new=AsyncMock(return_value=mock_pool)),
        patch("rova_agent.inngest_client.get_client", return_value=mock_inngest_client),
    ):
        result = await tool.invoke(args, run_id=RUN_ID, user_id=USER_ID, action_id=ACTION_ID)

    # Tool still succeeds even if Inngest emit fails
    assert result.ok is True


# ── 2. record_outcome ─────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_record_outcome_inserts_row_and_emits_event():
    """record_outcome inserts agent_observations row and emits rova/run.outcome_recorded."""
    from rova_agent.tools.hitl.record_outcome import RecordOutcomeTool, RecordOutcomeArgs

    mock_pool, mock_conn = _make_mock_pool(fetchval_return=5)  # tick=5

    mock_inngest_client = AsyncMock()
    mock_inngest_client.send = AsyncMock(return_value=["evt-id"])

    tool = RecordOutcomeTool()
    args = RecordOutcomeArgs(
        run_id=RUN_ID,
        node="executor",
        thought="Searched for job listings matching user criteria.",
        action="Called web_search with query 'Staff Engineer remote 2026'",
        outcome="Found 12 relevant job postings.",
        success=True,
        metadata={"results_count": 12},
    )

    with (
        patch("rova_agent.db.get_pool", new=AsyncMock(return_value=mock_pool)),
        patch("rova_agent.inngest_client.get_client", return_value=mock_inngest_client),
    ):
        result = await tool.invoke(args, run_id=RUN_ID, user_id=USER_ID, action_id=ACTION_ID)

    assert result.ok is True
    assert result.value is not None
    assert "observation_id" in result.value

    # Verify fetchval (tick derivation) was called
    mock_conn.fetchval.assert_called_once()
    tick_query = mock_conn.fetchval.call_args[0][0]
    assert "agent_observations" in tick_query
    assert "MAX(tick)" in tick_query

    # Verify INSERT into agent_observations was called
    mock_conn.execute.assert_called_once()
    insert_sql = mock_conn.execute.call_args[0][0]
    assert "agent_observations" in insert_sql
    assert "ON CONFLICT" in insert_sql

    # Verify Inngest event was emitted
    mock_inngest_client.send.assert_called_once()
    emitted_event: inngest.Event = mock_inngest_client.send.call_args[0][0]
    assert emitted_event.name == "rova/run.outcome_recorded"
    assert emitted_event.data["run_id"] == RUN_ID
    assert emitted_event.data["node"] == "executor"
    assert emitted_event.data["success"] is True


@pytest.mark.asyncio
async def test_record_outcome_validates_thought_length():
    """record_outcome raises ValidationError for thought > 200 chars."""
    from rova_agent.tools.hitl.record_outcome import RecordOutcomeArgs
    import pydantic

    with pytest.raises(pydantic.ValidationError, match="200 chars"):
        RecordOutcomeArgs(
            run_id=RUN_ID,
            node="test",
            thought="x" * 201,
            action="did something",
            outcome="something happened",
            success=True,
        )


@pytest.mark.asyncio
async def test_record_outcome_stores_correct_jsonb():
    """record_outcome stores action/outcome as JSONB dicts (not raw strings)."""
    from rova_agent.tools.hitl.record_outcome import RecordOutcomeTool, RecordOutcomeArgs

    mock_pool, mock_conn = _make_mock_pool(fetchval_return=0)

    mock_inngest_client = AsyncMock()
    mock_inngest_client.send = AsyncMock(return_value=["evt-id"])

    tool = RecordOutcomeTool()
    args = RecordOutcomeArgs(
        run_id=RUN_ID,
        node="planner",
        thought="Planned the next 3 steps.",
        action="Called planner LLM",
        outcome="Generated 3-step plan",
        success=True,
    )

    with (
        patch("rova_agent.db.get_pool", new=AsyncMock(return_value=mock_pool)),
        patch("rova_agent.inngest_client.get_client", return_value=mock_inngest_client),
    ):
        await tool.invoke(args, run_id=RUN_ID, user_id=USER_ID, action_id=ACTION_ID)

    insert_call_args = mock_conn.execute.call_args[0]
    # args[7] = action (jsonb string), args[8] = outcome (jsonb string)
    action_arg = insert_call_args[7]
    outcome_arg = insert_call_args[8]

    action_parsed = json.loads(action_arg)
    outcome_parsed = json.loads(outcome_arg)

    assert "summary" in action_parsed
    assert action_parsed["summary"] == "Called planner LLM"
    assert "summary" in outcome_parsed
    assert outcome_parsed["summary"] == "Generated 3-step plan"
    assert outcome_parsed["ok"] is True


# ── 3. request_skill ──────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_request_skill_inserts_row_and_emits_locked_event():
    """
    request_skill inserts skill_requests row and emits rova/skill.request
    with EXACTLY the locked T-P1v3-B5 payload schema.

    This is the byte-for-byte contract assertion that D-wave consumers depend on.
    """
    from rova_agent.tools.hitl.request_skill import RequestSkillTool, RequestSkillArgs

    mock_pool, mock_conn = _make_mock_pool()

    mock_inngest_client = AsyncMock()
    mock_inngest_client.send = AsyncMock(return_value=["evt-id"])

    tool = RequestSkillTool()
    proposed_sig = {
        "name": "send_calendar_invite",
        "args": {
            "recipient_email": {"type": "string"},
            "event_title": {"type": "string"},
            "start_time": {"type": "string", "format": "date-time"},
        },
        "returns": {"type": "object", "properties": {"invite_id": {"type": "string"}}},
    }
    args = RequestSkillArgs(
        run_id=RUN_ID,
        user_id=USER_ID,
        description="Need ability to send Google Calendar invites to interview candidates.",
        proposed_signature=proposed_sig,
    )

    with (
        patch("rova_agent.db.get_pool", new=AsyncMock(return_value=mock_pool)),
        patch("rova_agent.inngest_client.get_client", return_value=mock_inngest_client),
    ):
        result = await tool.invoke(args, run_id=RUN_ID, user_id=USER_ID, action_id=ACTION_ID)

    # Verify DB insert
    mock_conn.execute.assert_called_once()
    insert_sql = mock_conn.execute.call_args[0][0]
    assert "skill_requests" in insert_sql

    # Verify result shape
    assert result.ok is True
    assert result.value is not None
    assert "skill_request_id" in result.value
    assert result.value["status"] == "pending"

    # ── LOCKED PAYLOAD CONTRACT ASSERTION ────────────────────────────────────
    # The event data must exactly match the B5 contract:
    # {skill_request_id, run_id, user_id, description, proposed_signature, created_at}
    mock_inngest_client.send.assert_called_once()
    emitted_event: inngest.Event = mock_inngest_client.send.call_args[0][0]

    assert emitted_event.name == "rova/skill.request", (
        f"Event name must be 'rova/skill.request', got '{emitted_event.name}'"
    )

    data = emitted_event.data
    # Required top-level keys (locked contract)
    assert set(data.keys()) == {
        "skill_request_id",
        "run_id",
        "user_id",
        "description",
        "proposed_signature",
        "created_at",
    }, f"Payload keys mismatch: {set(data.keys())}"

    assert data["run_id"] == RUN_ID
    assert data["user_id"] == USER_ID
    assert data["description"] == args.description
    assert data["proposed_signature"] == proposed_sig
    assert data["skill_request_id"] == result.value["skill_request_id"]

    # created_at must be a valid ISO 8601 string
    created_at = data["created_at"]
    assert isinstance(created_at, str), "created_at must be a string"
    parsed_dt = datetime.fromisoformat(created_at)
    assert parsed_dt.tzinfo is not None, "created_at must be timezone-aware"


@pytest.mark.asyncio
async def test_request_skill_inngest_failure_does_not_raise():
    """Inngest emit failure is caught and tool still returns ok=True with DB insert."""
    from rova_agent.tools.hitl.request_skill import RequestSkillTool, RequestSkillArgs

    mock_pool, mock_conn = _make_mock_pool()
    mock_inngest_client = AsyncMock()
    mock_inngest_client.send = AsyncMock(side_effect=ConnectionError("inngest unreachable"))

    tool = RequestSkillTool()
    args = RequestSkillArgs(
        run_id=RUN_ID,
        user_id=USER_ID,
        description="Need PDF parsing tool.",
        proposed_signature={"name": "parse_pdf", "args": {}, "returns": {}},
    )

    with (
        patch("rova_agent.db.get_pool", new=AsyncMock(return_value=mock_pool)),
        patch("rova_agent.inngest_client.get_client", return_value=mock_inngest_client),
    ):
        result = await tool.invoke(args, run_id=RUN_ID, user_id=USER_ID, action_id=ACTION_ID)

    assert result.ok is True
    assert result.value["status"] == "pending"


# ── 4. Registry auto-registration ────────────────────────────────────────────

def test_hitl_tools_auto_register():
    """Importing rova_agent.tools.hitl registers all three tools in the global registry."""
    # Reset registry first to ensure clean state
    from rova_agent.tools.registry.runtime import ToolRegistry
    import rova_agent.tools.registry.runtime as _rt

    # Save original and create fresh registry
    original = _rt._registry
    _rt._registry = ToolRegistry()

    try:
        # Force re-import to trigger auto-registration
        import importlib
        import rova_agent.tools.hitl as hitl_pkg
        importlib.reload(hitl_pkg)

        registry = _rt.get_registry()
        tool_names = [t["name"] for t in registry.list()]
        assert "ask_user" in tool_names
        assert "record_outcome" in tool_names
        assert "request_skill" in tool_names
    finally:
        # Restore original registry
        _rt._registry = original


def test_hitl_tools_are_hitl_category():
    """All B5 tools have category='hitl'."""
    from rova_agent.tools.hitl.ask_user import AskUserTool
    from rova_agent.tools.hitl.record_outcome import RecordOutcomeTool
    from rova_agent.tools.hitl.request_skill import RequestSkillTool

    for cls in (AskUserTool, RecordOutcomeTool, RequestSkillTool):
        assert cls.category == "hitl", f"{cls.__name__} should have category='hitl'"
        assert cls.sandbox_required is False, (
            f"{cls.__name__} should not require sandbox"
        )


# ── 5. events.py locked schema ────────────────────────────────────────────────

def test_events_module_constants():
    """Events module exports the correct locked event name constants."""
    from rova_agent import events

    assert events.RUN_QUESTION_PENDING == "rova/run.question_pending"
    assert events.RUN_OUTCOME_RECORDED == "rova/run.outcome_recorded"
    assert events.SKILL_REQUEST == "rova/skill.request"


def test_make_skill_request_event_locked_schema():
    """make_skill_request_event produces the locked payload schema byte-for-byte."""
    from rova_agent.events import make_skill_request_event, SKILL_REQUEST

    skill_id = str(uuid.uuid4())
    run_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())
    ts = datetime(2026, 4, 25, 12, 0, 0, tzinfo=timezone.utc)
    proposed_sig = {"name": "foo_tool", "args": {"x": {"type": "int"}}, "returns": {}}

    event = make_skill_request_event(
        skill_request_id=skill_id,
        run_id=run_id,
        user_id=user_id,
        description="A test skill",
        proposed_signature=proposed_sig,
        created_at=ts,
    )

    assert event.name == SKILL_REQUEST
    data = event.data

    # Exact key set (locked)
    assert set(data.keys()) == {
        "skill_request_id",
        "run_id",
        "user_id",
        "description",
        "proposed_signature",
        "created_at",
    }

    assert data["skill_request_id"] == skill_id
    assert data["run_id"] == run_id
    assert data["user_id"] == user_id
    assert data["description"] == "A test skill"
    assert data["proposed_signature"] == proposed_sig
    assert data["created_at"] == ts.isoformat()
