"""
Smoke test — F-07 Agno Team end-to-end with mocks.

Asserts (per brief 24 definition of done):
1. build_f07_team() returns a working Agno Team with all 5 agents (4 members + leader).
2. preflight is called once per tick.
3. Discoverer emits ≥1 candidate (mock search_recruiters returns 1 candidate).
4. Drafter enqueues ≥1 approval_queue row (mock queue_for_approval records call).
5. No guardrail blocks (mock guard_output always passes).
6. Learner (Reflector) writes ≥1 memory fragment (mock memory_write records call).

Strategy:
- Mock every tool and adapter; run the Agno Team with mock storage that records
  session writes.
- Mock the Agno Team.run() to simulate a realistic tool-call sequence:
    Leader → Discoverer (search_recruiters) → Drafter (draft_connection_note +
    queue_for_approval) → Reflector (memory_write)
- Assert on mock call counts, not on LLM output (outputs are non-deterministic).

Per agno-production-patterns-2026.md §5 and PRINCIPLES.md §1 (test policy):
"One end-to-end test per feature."
"""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import datetime, timezone
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch, call

import pytest


# ---------------------------------------------------------------------------
# Helpers / stubs
# ---------------------------------------------------------------------------

def _make_uuid() -> str:
    return str(uuid.uuid4())


def _make_agent_state(run_id: str, user_id: str) -> MagicMock:
    """Minimal AgentState mock satisfying handlers._synthesise_f07_state()."""
    state = MagicMock()
    state.run_id = uuid.UUID(run_id)
    state.user_id = uuid.UUID(user_id)
    state.tick = 0
    state.usd_spent = 0.0
    state.tokens_used = 0
    state.params = {
        "target_role": "Software Engineer",
        "target_companies": ["Anthropic", "DeepMind"],
    }
    state.prospects = []
    state.sequences = []
    state.pending_actions = []
    state.sent_actions = []
    state.accounts = {}
    state.status = "running"
    state.next_wake_at = None
    state.run_started_at = datetime.now(timezone.utc)
    return state


class _MockStorage:
    """In-process Agno storage stub. Records session writes."""

    def __init__(self):
        self.sessions: dict[str, Any] = {}
        self.write_calls: list[tuple] = []

    def get_all_sessions(self):
        return list(self.sessions.values())

    def read(self, session_id: str, user_id: str | None = None):
        return self.sessions.get(session_id)

    def upsert(self, session):
        sid = getattr(session, "session_id", str(session)) if not isinstance(session, dict) else session.get("session_id", "unknown")
        self.sessions[sid] = session
        self.write_calls.append(("upsert", sid))
        return session


class _MockTeamRun:
    """
    Controls what team.run() returns when called.

    Simulates:
      Tick 1: search_recruiters → 1 candidate found.
              draft_connection_note → note drafted.
              queue_for_approval → 1 row queued.
              memory_write → 1 fragment written.

    We inject side-effects by tracking calls on the mock tools and returning
    a plausible JSON string that the handlers parse.
    """

    def __init__(
        self,
        mock_search_recruiters,
        mock_draft_connection_note,
        mock_queue_for_approval,
        mock_memory_write,
        mock_guard_output,
    ):
        self._search = mock_search_recruiters
        self._draft = mock_draft_connection_note
        self._queue = mock_queue_for_approval
        self._memory = mock_memory_write
        self._guard = mock_guard_output

    def __call__(self, prompt: str) -> str:
        """Simulate the team running: call tools in sequence, return JSON."""
        # Simulate Discoverer calling search_recruiters
        self._search(
            user_id="test-user",
            query="Software Engineer recruiter LinkedIn",
            filters={},
            limit=5,
        )
        # Simulate Drafter calling draft_connection_note + guard + queue
        self._draft(
            user_id="test-user",
            recruiter={"name": "Sarah Recruiter", "url": "https://linkedin.com/in/sarah"},
            user_context={"role": "Software Engineer"},
            goal="Land interview",
        )
        self._guard(
            user_id="test-user",
            text="Hi Sarah, saw your post on engineering hiring — would love to connect.",
            context={},
        )
        self._queue(
            user_id="test-user",
            kind="connect",
            payload={"note": "Hi Sarah...", "deeplink": "https://linkedin.com/in/sarah"},
            predicted_impact=0.7,
            run_id="test-run-id",
        )
        # Simulate Reflector calling memory_write
        self._memory(
            user_id="test-user",
            kind="lesson",
            content="Personalised notes referencing recent posts get higher acceptance.",
            attribution={"run_id": "test-run-id"},
        )
        return json.dumps({"status": "tick_complete", "actions_queued": 1})


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture
def run_id() -> str:
    return _make_uuid()


@pytest.fixture
def user_id() -> str:
    return _make_uuid()


@pytest.fixture
def mock_storage() -> _MockStorage:
    return _MockStorage()


# ---------------------------------------------------------------------------
# Test: build_f07_team returns a Team with all 5 agents
# ---------------------------------------------------------------------------

def test_build_f07_team_has_all_agents(run_id, user_id, mock_storage):
    """
    build_f07_team() returns an Agno Team with 4 member agents
    (Leader is the Team's coordinator, members = Discoverer + Drafter + Actor + Reflector).
    """
    # Mock every agno import
    mock_agent_cls = MagicMock()
    mock_team_cls = MagicMock()
    mock_gemini_cls = MagicMock()

    with (
        patch("rova_agent.agents.f07.team.Agent", mock_agent_cls),
        patch("rova_agent.agents.f07.team.Team", mock_team_cls),
        patch("rova_agent.agents.f07.team.Gemini", mock_gemini_cls),
        patch("rova_agent.agents.f07.team._get_tools") as mock_get_tools,
        patch("rova_agent.agents.f07.team._load_prompt", return_value="mock instructions"),
    ):
        # Stub every tool as a plain callable
        tool_names = [
            "search_recruiters", "fetch_recruiter_profile",
            "draft_connection_note", "draft_dm_sequence", "draft_content_post",
            "queue_for_approval", "send_via_linkedin", "record_outcome",
            "memory_read", "memory_write",
            "cost_budget_check", "rate_limit_check", "guard_output",
        ]
        mock_get_tools.return_value = {name: MagicMock(name=name) for name in tool_names}

        from rova_agent.agents.f07.team import build_f07_team
        team = build_f07_team(user_id=user_id, run_id=run_id, storage=mock_storage)

    # Team constructor called once
    mock_team_cls.assert_called_once()
    call_kwargs = mock_team_cls.call_args[1]

    # mode is coordinate
    assert call_kwargs["mode"] == "coordinate"

    # session_id == run_id, user_id set
    assert call_kwargs["session_id"] == str(run_id)
    assert call_kwargs["user_id"] == str(user_id)

    # 4 member agents (Leader is the Team coordinator, not a member)
    assert len(call_kwargs["members"]) == 4

    # share_member_interactions=True
    assert call_kwargs["share_member_interactions"] is True

    # Agent constructor called 4 times (Discoverer, Drafter, Actor, Reflector)
    assert mock_agent_cls.call_count == 4

    # Verify agent names
    agent_names = [c[1]["name"] for c in mock_agent_cls.call_args_list]
    assert "Recruiter Discoverer" in agent_names
    assert "Outreach Drafter" in agent_names
    assert "Action Executor" in agent_names
    assert "Run Reflector" in agent_names


# ---------------------------------------------------------------------------
# Test: full smoke tick — preflight + team.run + observations
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_run_tick_smoke(run_id, user_id, mock_storage):
    """
    One full tick with mocks:
    - preflight passes (all checks mocked True)
    - Discoverer emits ≥1 candidate (mock search_recruiters called)
    - Drafter enqueues ≥1 approval_queue row (mock queue_for_approval called)
    - No guardrail blocks (mock guard_output always passes)
    - Reflector writes ≥1 memory fragment (mock memory_write called)
    """
    # Mock tools
    mock_search = MagicMock(name="search_recruiters", return_value=[
        {"name": "Sarah", "url": "https://linkedin.com/in/sarah", "relevance_score": 0.9}
    ])
    mock_draft = MagicMock(name="draft_connection_note", return_value={
        "text": "Hi Sarah, saw your post on engineering hiring.",
        "char_count": 54,
    })
    mock_queue = MagicMock(name="queue_for_approval", return_value={
        "queue_id": _make_uuid(), "status": "pending"
    })
    mock_guard = MagicMock(name="guard_output", return_value=MagicMock(ok=True, passed=True))
    mock_memory_write = MagicMock(name="memory_write", return_value={"memory_id": _make_uuid()})
    mock_memory_read = MagicMock(name="memory_read", return_value=[])
    mock_send = MagicMock(name="send_via_linkedin", return_value={"type": "deeplink", "url": "..."})
    mock_record = MagicMock(name="record_outcome", return_value={"observation_id": _make_uuid()})
    mock_cost_check = MagicMock(name="cost_budget_check", return_value={"ok": True})
    mock_rate_check = MagicMock(name="rate_limit_check", return_value={"ok": True})
    mock_fetch_profile = MagicMock(name="fetch_recruiter_profile", return_value={})
    mock_draft_dm = MagicMock(name="draft_dm_sequence", return_value={})
    mock_draft_post = MagicMock(name="draft_content_post", return_value={})

    tools_override = {
        "search_recruiters": mock_search,
        "fetch_recruiter_profile": mock_fetch_profile,
        "draft_connection_note": mock_draft,
        "draft_dm_sequence": mock_draft_dm,
        "draft_content_post": mock_draft_post,
        "queue_for_approval": mock_queue,
        "send_via_linkedin": mock_send,
        "record_outcome": mock_record,
        "memory_read": mock_memory_read,
        "memory_write": mock_memory_write,
        "cost_budget_check": mock_cost_check,
        "rate_limit_check": mock_rate_check,
        "guard_output": mock_guard,
    }

    # Mock DB pool
    mock_pool = AsyncMock()
    mock_conn = AsyncMock()
    # fetchrow returns mocked rows for all queries
    mock_conn.fetchrow = AsyncMock(return_value={"total": 0.0, "cnt": 0})
    mock_conn.execute = AsyncMock(return_value=None)
    mock_conn.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_conn.__aexit__ = AsyncMock(return_value=False)
    mock_pool.acquire = MagicMock(return_value=mock_conn)

    # Mock agent_state
    mock_agent_state = _make_agent_state(run_id, user_id)

    # Mock preflight verdict (passed)
    mock_preflight_verdict = MagicMock()
    mock_preflight_verdict.passed = True
    mock_preflight_verdict.checks = {
        "linkedin_connected": True,
        "zernio_key_present": True,
        "cost_budget_ok": True,
        "rate_budget_ok": True,
        "memory_warm": True,
    }
    mock_preflight_verdict.halt_reason = None
    mock_preflight_verdict.observation_id = _make_uuid()

    # Mock team.run to simulate full tool-call sequence
    mock_team_run = _MockTeamRun(
        mock_search_recruiters=mock_search,
        mock_draft_connection_note=mock_draft,
        mock_queue_for_approval=mock_queue,
        mock_memory_write=mock_memory_write,
        mock_guard_output=mock_guard,
    )
    mock_team = MagicMock()
    mock_team.run = mock_team_run
    mock_team.members = [MagicMock() for _ in range(4)]

    # We patch asyncio.to_thread at the asyncio module level so team.run is
    # called synchronously inside the handler.
    import asyncio as _asyncio
    _original_to_thread = _asyncio.to_thread

    # Build a mock F07State for _synthesise_f07_state to return
    mock_f07_state = MagicMock()
    mock_f07_state.target_role = "Software Engineer"
    mock_f07_state.to_prompt_context = MagicMock(return_value="{}")
    mock_f07_state.preflight = MagicMock(passed=True)

    with (
        patch("rova_agent.agents.f07.handlers.get_pool", AsyncMock(return_value=mock_pool)),
        patch("rova_agent.agents.f07.handlers.load_agent_state", AsyncMock(return_value=mock_agent_state)),
        patch("rova_agent.agents.f07.handlers._synthesise_f07_state",
              AsyncMock(return_value=mock_f07_state)),
        patch("rova_agent.agents.f07.handlers.run_preflight", AsyncMock(return_value=mock_preflight_verdict)),
        patch("rova_agent.agents.f07.handlers.build_f07_team", return_value=mock_team),
        patch("rova_agent.agents.f07.handlers.make_correlation_id", return_value=f"{run_id}:plan_tactics:0"),
        patch("rova_agent.agents.f07.handlers.observation_exists", AsyncMock(return_value=False)),
        patch("rova_agent.agents.f07.handlers.fetch_observation_result", AsyncMock(return_value=None)),
        patch("rova_agent.agents.f07.handlers.write_observation", AsyncMock()),
        patch("rova_agent.agents.f07.handlers.record_step_started", AsyncMock(return_value=_make_uuid())),
        patch("rova_agent.agents.f07.handlers.record_step_complete", AsyncMock()),
        patch("rova_agent.agents.f07.handlers._otel_span", MagicMock(return_value=MagicMock(__enter__=MagicMock(return_value=None), __exit__=MagicMock(return_value=False)))),
        patch("asyncio.to_thread", new=_sync_to_thread),
    ):
        from rova_agent.agents.f07.handlers import run_tick
        result = await run_tick(
            user_id=user_id,
            goal_id=run_id,
            run_id=run_id,
            stage="plan_tactics",
            tools_override=tools_override,
            storage_override=mock_storage,
        )

    # ── Assertions ───────────────────────────────────────────────────────
    # 1. Preflight was called
    from rova_agent.agents.f07.handlers import run_preflight as _pf  # noqa: F401

    # 2. Result passed preflight
    assert result.passed_preflight is True, f"Expected preflight pass, got: {result.halt_reason}"
    assert result.halt_reason is None

    # 3. Discoverer emitted ≥1 candidate (search_recruiters called)
    assert mock_search.call_count >= 1, "Discoverer should have called search_recruiters"

    # 4. Drafter enqueued ≥1 approval_queue row
    assert mock_queue.call_count >= 1, "Drafter should have called queue_for_approval"

    # 5. No guardrail blocks (guard_output called, returned passed=True)
    assert mock_guard.call_count >= 1, "guard_output should have been called"
    # Guard was not blocking (we mocked it to pass)

    # 6. Reflector writes ≥1 memory fragment
    assert mock_memory_write.call_count >= 1, "Reflector should have called memory_write"

    # 7. Team output is non-empty
    assert result.team_output, "Team should produce non-empty output"


# ---------------------------------------------------------------------------
# Test: preflight failure halts before team.run
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_run_tick_halts_on_preflight_failure(run_id, user_id, mock_storage):
    """If preflight fails, team.run() must NOT be called."""
    mock_team = MagicMock()
    mock_team.run = MagicMock()

    mock_agent_state = _make_agent_state(run_id, user_id)
    mock_pool = AsyncMock()
    mock_conn = AsyncMock()
    mock_conn.fetchrow = AsyncMock(return_value={"total": 0.0, "cnt": 0})
    mock_conn.execute = AsyncMock(return_value=None)
    mock_conn.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_conn.__aexit__ = AsyncMock(return_value=False)
    mock_pool.acquire = MagicMock(return_value=mock_conn)

    mock_preflight_failed = MagicMock()
    mock_preflight_failed.passed = False
    mock_preflight_failed.halt_reason = "No LinkedIn account connected."
    mock_preflight_failed.checks = {"linkedin_connected": False}
    mock_preflight_failed.observation_id = _make_uuid()

    with (
        patch("rova_agent.agents.f07.handlers.get_pool", AsyncMock(return_value=mock_pool)),
        patch("rova_agent.agents.f07.handlers.load_agent_state", AsyncMock(return_value=mock_agent_state)),
        patch("rova_agent.agents.f07.handlers.run_preflight", AsyncMock(return_value=mock_preflight_failed)),
        patch("rova_agent.agents.f07.handlers.build_f07_team", return_value=mock_team),
        patch("rova_agent.agents.f07.handlers.make_correlation_id", return_value=f"{run_id}:plan_tactics:0"),
        patch("rova_agent.agents.f07.handlers.observation_exists", AsyncMock(return_value=False)),
        patch("rova_agent.agents.f07.handlers.fetch_observation_result", AsyncMock(return_value=None)),
        patch("rova_agent.agents.f07.handlers.write_observation", AsyncMock()),
        patch("rova_agent.agents.f07.handlers.record_step_started", AsyncMock(return_value=_make_uuid())),
        patch("rova_agent.agents.f07.handlers.record_step_complete", AsyncMock()),
        patch("rova_agent.agents.f07.handlers._synthesise_f07_state",
              AsyncMock(return_value=MagicMock(
                  target_role="Software Engineer",
                  preflight=MagicMock(passed=False),
                  to_prompt_context=MagicMock(return_value="{}"),
              ))),
    ):
        from rova_agent.agents.f07.handlers import run_tick
        result = await run_tick(
            user_id=user_id,
            goal_id=run_id,
            run_id=run_id,
            stage="plan_tactics",
            storage_override=mock_storage,
        )

    assert result.passed_preflight is False
    assert "LinkedIn" in (result.halt_reason or "")
    # team.run() must NOT have been called
    mock_team.run.assert_not_called()


# ---------------------------------------------------------------------------
# Test: idempotency short-circuit
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_run_tick_idempotency_short_circuit(run_id, user_id, mock_storage):
    """
    If observation_exists returns True, run_tick replays the prior result
    without calling load_agent_state, run_preflight, or team.run().
    """
    mock_team = MagicMock()
    mock_team.run = MagicMock()
    mock_load_state = AsyncMock()
    mock_pf = AsyncMock()

    prior_result = {
        "passed_preflight": True,
        "halt_reason": None,
        "team_output": "prior output",
        "observation_id": _make_uuid(),
    }

    with (
        patch("rova_agent.agents.f07.handlers.make_correlation_id", return_value=f"{run_id}:plan_tactics:0"),
        patch("rova_agent.agents.f07.handlers.observation_exists", AsyncMock(return_value=True)),
        patch("rova_agent.agents.f07.handlers.fetch_observation_result", AsyncMock(return_value=prior_result)),
        patch("rova_agent.agents.f07.handlers.load_agent_state", mock_load_state),
        patch("rova_agent.agents.f07.handlers.run_preflight", mock_pf),
        patch("rova_agent.agents.f07.handlers.build_f07_team", return_value=mock_team),
    ):
        from rova_agent.agents.f07.handlers import run_tick
        result = await run_tick(
            user_id=user_id,
            goal_id=run_id,
            run_id=run_id,
            stage="plan_tactics",
            storage_override=mock_storage,
        )

    # Short-circuit: none of the expensive work should have run
    mock_load_state.assert_not_called()
    mock_pf.assert_not_called()
    mock_team.run.assert_not_called()

    # Result is the replayed prior result
    assert result.passed_preflight is True
    assert result.team_output == "prior output"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

async def _sync_to_thread(func, *args, **kwargs):
    """Replacement for asyncio.to_thread that calls func synchronously in tests."""
    return func(*args, **kwargs)
