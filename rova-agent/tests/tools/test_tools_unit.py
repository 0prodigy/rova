"""
Unit tests for rova_agent.tools (Brief 22).

External calls (Tavily, Apify, Gemini, asyncpg, Inngest) are mocked.
DB interactions use AsyncMock'd pool.

Run with: pytest tests/tools/test_tools_unit.py -v
Manual note: OTel + Langfuse spans cannot be asserted without a real
endpoint; those are verified via Grafana / Langfuse dashboards in staging.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest


# ── Fixtures ──────────────────────────────────────────────────────────────


USER_ID = "test-user-id-001"
RUN_ID = "test-run-id-001"


@pytest.fixture(autouse=True)
def set_run_context():
    """Wire contextvars so assert_user_id passes in every test."""
    from rova_agent.tools.common import set_run_context
    set_run_context(run_id=RUN_ID, user_id=USER_ID)
    yield


@pytest.fixture
def mock_pool():
    """Mock asyncpg pool with a context-manager-compatible acquire()."""
    pool = MagicMock()
    conn = AsyncMock()
    conn.fetchrow = AsyncMock()
    conn.fetch = AsyncMock(return_value=[])
    conn.fetchval = AsyncMock(return_value=None)
    conn.execute = AsyncMock(return_value=None)
    # transaction() returns a context manager that does nothing
    tx = MagicMock()
    tx.__aenter__ = AsyncMock(return_value=None)
    tx.__aexit__ = AsyncMock(return_value=False)
    conn.transaction = MagicMock(return_value=tx)
    # acquire() is a context manager
    acquire_cm = MagicMock()
    acquire_cm.__aenter__ = AsyncMock(return_value=conn)
    acquire_cm.__aexit__ = AsyncMock(return_value=False)
    pool.acquire = MagicMock(return_value=acquire_cm)
    return pool, conn


# ── queue_for_approval ────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_queue_for_approval_writes_row(mock_pool):
    """Happy path: inserts a row and returns pending status."""
    pool, conn = mock_pool
    conn.fetchval = AsyncMock(return_value=False)  # auto_approve = false

    with patch("rova_agent.tools.queue.get_pool", AsyncMock(return_value=pool)):
        from rova_agent.tools.queue import queue_for_approval

        row = await queue_for_approval(
            user_id=USER_ID,
            kind="connection_note",
            payload={"url": "https://linkedin.com/in/test", "text": "Hi there"},
            predicted_impact="37% acceptance",
            run_id=RUN_ID,
        )

    assert row.user_id == USER_ID
    assert row.kind == "connection_note"
    assert row.status == "pending"
    assert row.id  # uuid was set
    conn.execute.assert_called_once()


@pytest.mark.asyncio
async def test_queue_for_approval_auto_approve(mock_pool):
    """Auto-approve path: status = auto_approved and Inngest event emitted."""
    pool, conn = mock_pool
    conn.fetchval = AsyncMock(return_value=True)  # auto_approve = true

    with (
        patch("rova_agent.tools.queue.get_pool", AsyncMock(return_value=pool)),
        patch("rova_agent.tools.queue._emit_inngest_approved", AsyncMock()) as mock_emit,
    ):
        from rova_agent.tools.queue import queue_for_approval

        row = await queue_for_approval(
            user_id=USER_ID,
            kind="dm_day4",
            payload={"text": "Hello recruiter"},
            run_id=RUN_ID,
        )

    assert row.status == "auto_approved"
    mock_emit.assert_called_once()
    call_kwargs = mock_emit.call_args.kwargs
    assert call_kwargs["user_id"] == USER_ID
    assert call_kwargs["queue_id"] == row.id


# ── memory_write / memory_read round-trip ─────────────────────────────────


@pytest.mark.asyncio
async def test_memory_write_inserts_row(mock_pool):
    """memory_write embeds content and inserts a row."""
    pool, conn = mock_pool
    fake_embedding = [0.1] * 768

    with (
        patch("rova_agent.tools.memory._embed_text", AsyncMock(return_value=fake_embedding)),
        patch("rova_agent.tools.memory.get_pool", AsyncMock(return_value=pool)),
    ):
        from rova_agent.tools.memory import memory_write

        result = await memory_write(
            user_id=USER_ID,
            kind="recruiter_interaction",
            content="Sent connection note to Sarah at Google",
            attribution=f"tool:draft_connection_note:{RUN_ID}",
        )

    assert result.user_id == USER_ID
    assert result.kind == "recruiter_interaction"
    assert result.embedding_model == "gemini"
    conn.execute.assert_called_once()


@pytest.mark.asyncio
async def test_memory_read_returns_fragments(mock_pool):
    """memory_read performs pgvector search and returns MemoryFragments."""
    pool, conn = mock_pool
    fake_embedding = [0.2] * 768

    now = datetime.now(timezone.utc)
    conn.fetch = AsyncMock(
        return_value=[
            {
                "id": str(uuid.uuid4()),
                "kind": "recruiter_interaction",
                "content": "Connected with James from Stripe",
                "attribution": "tool:draft_connection_note:run1",
                "similarity": 0.87,
                "created_at": now,
            }
        ]
    )

    with (
        patch("rova_agent.tools.memory._embed_text", AsyncMock(return_value=fake_embedding)),
        patch("rova_agent.tools.memory.get_pool", AsyncMock(return_value=pool)),
    ):
        from rova_agent.tools.memory import memory_read

        fragments = await memory_read(
            user_id=USER_ID,
            query="recruiters at fintech companies",
            k=5,
        )

    assert len(fragments) == 1
    assert fragments[0].kind == "recruiter_interaction"
    assert fragments[0].similarity == 0.87
    conn.fetch.assert_called_once()


# ── guard_output ──────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_guard_output_clean_text():
    """Clean text returns passed=True."""
    from rova_agent.tools.guardrails_shim import guard_output

    with patch("rova_agent.tools.guardrails_shim._run_detoxify", AsyncMock(return_value=(0.01, None))):
        verdict = await guard_output(
            user_id=USER_ID,
            text="Hi Sarah, I saw your post on remote hiring. Would love to connect.",
        )

    assert verdict.passed is True
    assert verdict.violation is None
    assert verdict.score < 0.5


@pytest.mark.asyncio
async def test_guard_output_toxic_text():
    """Toxic text returns passed=False with violation detail."""
    from rova_agent.tools.guardrails_shim import guard_output

    with patch(
        "rova_agent.tools.guardrails_shim._run_detoxify",
        AsyncMock(return_value=(0.92, "toxicity")),
    ):
        verdict = await guard_output(
            user_id=USER_ID,
            text="This is a very toxic message",
        )

    assert verdict.passed is False
    assert verdict.violation == "toxicity"
    assert verdict.score == pytest.approx(0.92, abs=0.01)


@pytest.mark.asyncio
async def test_guard_output_empty_text():
    """Empty text passes without calling Detoxify."""
    from rova_agent.tools.guardrails_shim import guard_output

    with patch(
        "rova_agent.tools.guardrails_shim._run_detoxify",
        AsyncMock(side_effect=AssertionError("should not be called")),
    ):
        verdict = await guard_output(user_id=USER_ID, text="")

    assert verdict.passed is True


# ── search_recruiters ─────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_search_recruiters_returns_candidates():
    """search_recruiters parses Tavily response into RecruiterCandidate list."""
    fake_tavily_response = {
        "results": [
            {
                "url": "https://www.linkedin.com/in/john-doe",
                "title": "John Doe | Senior Technical Recruiter at Stripe",
                "content": "Hiring for engineering roles",
                "score": 0.85,
            },
            {
                "url": "https://someotherdomain.com/page",  # not linkedin/in — should be filtered
                "title": "Not LinkedIn",
                "content": "irrelevant",
                "score": 0.5,
            },
        ]
    }

    mock_response = MagicMock()
    mock_response.json = MagicMock(return_value=fake_tavily_response)
    mock_response.raise_for_status = MagicMock()

    mock_client = AsyncMock()
    mock_client.post = AsyncMock(return_value=mock_response)

    with (
        patch("rova_agent.tools.search.httpx.AsyncClient") as mock_http,
        patch("rova_agent.settings.get_settings") as mock_settings,
    ):
        mock_settings.return_value.TAVILY_API_KEY = "test-key"
        mock_http.return_value.__aenter__ = AsyncMock(return_value=mock_client)
        mock_http.return_value.__aexit__ = AsyncMock(return_value=False)

        from rova_agent.tools.search import search_recruiters
        from rova_agent.tools.types import RecruiterFilters

        results = await search_recruiters(
            user_id=USER_ID,
            query="senior technical recruiter fintech",
            filters=RecruiterFilters(seniority="senior", industry="fintech"),
            limit=10,
        )

    assert len(results) == 1  # non-linkedin URL filtered out
    assert "linkedin.com/in/" in results[0].url
    assert results[0].signal_score > 0


# ── record_outcome ────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_record_outcome_writes_row(mock_pool):
    """record_outcome inserts a row and returns ObservationRow."""
    pool, conn = mock_pool

    with patch("rova_agent.tools.observations.get_pool", AsyncMock(return_value=pool)):
        from rova_agent.tools.observations import record_outcome

        obs = await record_outcome(
            user_id=USER_ID,
            action_id="queue-abc-123",
            outcome_kind="connection_accepted",
            metrics={"reply_latency_hours": 2},
        )

    assert obs.action_id == "queue-abc-123"
    assert obs.outcome_kind == "connection_accepted"
    assert obs.metrics == {"reply_latency_hours": 2}
    conn.execute.assert_called_once()


# ── cost_budget_check ─────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_cost_budget_check_allowed(mock_pool):
    """Budget check returns allowed=True when spend is under cap."""
    pool, conn = mock_pool
    conn.fetchrow = AsyncMock(
        side_effect=[
            {"subscription_tier": "launch"},  # profiles query
            {"total_spent": 0.50},             # usage_events sum
        ]
    )

    with patch("rova_agent.tools.budgets.get_pool", AsyncMock(return_value=pool)):
        from rova_agent.tools.budgets import cost_budget_check

        result = await cost_budget_check(
            user_id=USER_ID,
            operation="draft_connection_note",
            estimate_usd=0.001,
        )

    assert result.allowed is True
    assert result.remaining_usd > 0
    assert result.tier_cap_usd == 2.85  # launch tier


@pytest.mark.asyncio
async def test_cost_budget_check_blocked(mock_pool):
    """Budget check returns allowed=False when spend exceeds cap."""
    pool, conn = mock_pool
    conn.fetchrow = AsyncMock(
        side_effect=[
            {"subscription_tier": "launch"},
            {"total_spent": 2.84},  # almost at cap
        ]
    )

    with patch("rova_agent.tools.budgets.get_pool", AsyncMock(return_value=pool)):
        from rova_agent.tools.budgets import cost_budget_check

        result = await cost_budget_check(
            user_id=USER_ID,
            operation="expensive_op",
            estimate_usd=0.50,  # this would push over 2.85 cap
        )

    assert result.allowed is False
    assert result.reason_if_blocked is not None


# ── rate_limit_check ──────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_rate_limit_check_allowed(mock_pool):
    """Rate limit check allows action when under daily cap."""
    pool, conn = mock_pool
    conn.fetchrow = AsyncMock(
        side_effect=[
            {"daily_count": 5},   # 5 connection requests today
            None,                 # no last action timestamp
        ]
    )

    with patch("rova_agent.tools.budgets.get_pool", AsyncMock(return_value=pool)):
        from rova_agent.tools.budgets import rate_limit_check

        result = await rate_limit_check(
            user_id=USER_ID,
            platform="linkedin",
            action="connection_request",
        )

    assert result.allowed is True
    assert result.daily_used == 5
    assert result.daily_cap == 20


@pytest.mark.asyncio
async def test_rate_limit_check_capped(mock_pool):
    """Rate limit check blocks action when daily cap reached."""
    pool, conn = mock_pool
    conn.fetchrow = AsyncMock(
        side_effect=[
            {"daily_count": 20},  # exactly at cap
            None,
        ]
    )

    with patch("rova_agent.tools.budgets.get_pool", AsyncMock(return_value=pool)):
        from rova_agent.tools.budgets import rate_limit_check

        result = await rate_limit_check(
            user_id=USER_ID,
            platform="linkedin",
            action="connection_request",
        )

    assert result.allowed is False
    assert result.daily_used == 20
    assert "cap reached" in (result.reason or "")


# ── UserIdMismatch guard ──────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_user_id_mismatch_raises():
    """Passing a different user_id raises UserIdMismatch."""
    from rova_agent.tools.common import set_run_context, UserIdMismatch
    set_run_context(run_id=RUN_ID, user_id="legitimate-user")

    with pytest.raises(UserIdMismatch):
        from rova_agent.tools.observations import record_outcome
        await record_outcome(
            user_id="ATTACKER",
            action_id="fake-action",
            outcome_kind="test",
        )


# ── send_via_linkedin deeplink ────────────────────────────────────────────


@pytest.mark.asyncio
async def test_send_via_linkedin_cold_returns_deeplink(mock_pool):
    """Cold connection note returns deeplink envelope, not 'sent'."""
    pool, conn = mock_pool
    conn.fetchrow = AsyncMock(
        return_value={
            "id": "queue-123",
            "user_id": USER_ID,
            "kind": "connection_note",
            "payload": json.dumps({"recipient_url": "https://linkedin.com/in/john-doe", "text": "Hi"}),
            "status": "approved",
        }
    )
    conn.execute = AsyncMock()

    with patch("rova_agent.tools.queue.get_pool", AsyncMock(return_value=pool)):
        from rova_agent.tools.queue import send_via_linkedin

        result = await send_via_linkedin(user_id=USER_ID, queue_id="queue-123")

    assert result.status == "deeplink_required"
    assert result.envelope is not None
    assert "linkedin.com/in/john-doe" in result.envelope.deeplink
    assert result.envelope.queue_id == "queue-123"
