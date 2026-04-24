"""
Learning hook tests — no DB required (uses mocked store.write_long).

Contract:
  - 5 observations with 1 correction → reflect_and_learn writes ≥ 2 lesson fragments
    + 1 correction fragment (≥ 3 total fragments).
  - Correction kind is correctly classified (edit vs reject_with_note).
  - Each fragment has the correct MemoryKind.

These tests mock the LLM and the DB write to avoid external dependencies.
"""

from __future__ import annotations

import uuid
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import UUID

import pytest

from rova_agent.memory.schema import MemoryKind, MemoryWrite


# ── Helpers ───────────────────────────────────────────────────────────────

def _make_observations(n: int = 5) -> list[dict[str, Any]]:
    """Generate n synthetic agent observations, last one with a user correction."""
    observations = []
    for i in range(n - 1):
        observations.append({
            "step": f"step_{i}",
            "thought": f"Thinking about prospect {i}",
            "action": f"Sent connection request to prospect_{i}",
            "final_action": f"Sent connection request to prospect_{i}",
            "outcome": "accepted" if i % 2 == 0 else "pending",
            "predicted_outcome": "accepted",
            "was_approved": True,
        })

    # Last observation: user edited the agent's draft before approval
    observations.append({
        "step": "step_final",
        "thought": "Drafting personalised message",
        "action": "Hi, I'd like to connect with you.",
        "final_action": "Hi Sarah, your work at Anthropic on alignment is inspiring. I'd love to connect.",
        "outcome": "sent",
        "was_approved": True,
    })
    return observations


def _make_observations_with_rejection(n: int = 5) -> list[dict[str, Any]]:
    """Observations where user rejected the last draft with a note."""
    obs = _make_observations(n - 1)
    obs.append({
        "step": "step_rejected",
        "thought": "Drafting connection message",
        "action": "Hi there, let's connect!",
        "final_action": "Hi there, let's connect!",
        "outcome": None,
        "was_approved": False,
        "rejection_note": "Too generic — needs personalisation",
    })
    return obs


# ── Tests ─────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_reflect_and_learn_writes_3_fragments():
    """
    5 observations + 1 user edit correction → ≥ 3 fragments written.
    Kinds must include at least 1 lesson and 1 correction.
    """
    run_id = UUID(str(uuid.uuid4()))
    user_id = UUID(str(uuid.uuid4()))
    observations = _make_observations(5)

    written: list[MemoryWrite] = []

    async def mock_write_long(write: MemoryWrite, *, pool: Any, **kwargs) -> UUID:
        written.append(write)
        return UUID(str(uuid.uuid4()))

    # Mock LLM to return 2 lessons + 1 outcome delta
    async def mock_llm_reflect(**kwargs):
        return (
            ["LinkedIn connection requests sent Tue-Thu 9-11 AM have best acceptance rate.",
             "Personalised messages with a specific compliment get 2x replies."],
            ["Predicted 3 acceptances, got 2 — slight overestimate of acceptance rate."],
        )

    with (
        patch("rova_agent.memory.store.write_long", side_effect=mock_write_long),
        patch("rova_agent.memory.learn._llm_reflect", side_effect=mock_llm_reflect),
    ):
        from rova_agent.memory.learn import reflect_and_learn

        count = await reflect_and_learn(
            run_id=run_id,
            user_id=user_id,
            goal="f07_linkedin_interview",
            observations=observations,
            pool=MagicMock(),
        )

    assert count >= 3, f"Expected ≥ 3 fragments, got {count}"
    assert len(written) >= 3

    kinds = {w.kind for w in written}
    assert MemoryKind.lesson in kinds, f"Expected lesson kind in {kinds}"
    assert MemoryKind.correction in kinds, f"Expected correction kind in {kinds}"

    # Correction fragment has back-reference to run_id
    correction_frags = [w for w in written if w.kind == MemoryKind.correction]
    assert len(correction_frags) >= 1
    assert correction_frags[0].source_run_id == run_id


@pytest.mark.asyncio
async def test_reflect_and_learn_rejection_with_note():
    """User rejection with note → kind=correction fragment with note in meta."""
    run_id = UUID(str(uuid.uuid4()))
    user_id = UUID(str(uuid.uuid4()))
    observations = _make_observations_with_rejection(5)

    written: list[MemoryWrite] = []

    async def mock_write_long(write: MemoryWrite, *, pool: Any, **kwargs) -> UUID:
        written.append(write)
        return UUID(str(uuid.uuid4()))

    async def mock_llm_reflect(**kwargs):
        return (["Lesson about personalisation."], [])

    with (
        patch("rova_agent.memory.store.write_long", side_effect=mock_write_long),
        patch("rova_agent.memory.learn._llm_reflect", side_effect=mock_llm_reflect),
    ):
        from rova_agent.memory.learn import reflect_and_learn

        count = await reflect_and_learn(
            run_id=run_id,
            user_id=user_id,
            goal="f07_linkedin_interview",
            observations=observations,
            pool=MagicMock(),
        )

    correction_frags = [w for w in written if w.kind == MemoryKind.correction]
    assert len(correction_frags) >= 1, "Expected at least 1 correction fragment"

    corr = correction_frags[0]
    assert corr.meta.get("correction_kind") == "reject_with_note"
    assert "Too generic" in corr.meta.get("rejection_note", "")


@pytest.mark.asyncio
async def test_reflect_and_learn_empty_observations():
    """No observations → 0 fragments written, function returns 0."""
    run_id = UUID(str(uuid.uuid4()))
    user_id = UUID(str(uuid.uuid4()))

    with patch("rova_agent.memory.store.write_long") as mock_write:
        from rova_agent.memory.learn import reflect_and_learn

        count = await reflect_and_learn(
            run_id=run_id,
            user_id=user_id,
            goal="f07_linkedin_interview",
            observations=[],
            pool=MagicMock(),
        )

    assert count == 0
    mock_write.assert_not_called()


@pytest.mark.asyncio
async def test_reflect_and_learn_llm_failure_still_writes_corrections():
    """
    If LLM reflection fails, corrections extracted from observations
    are still written (non-fatal degradation).
    """
    run_id = UUID(str(uuid.uuid4()))
    user_id = UUID(str(uuid.uuid4()))
    observations = _make_observations(5)  # includes 1 user edit

    written: list[MemoryWrite] = []

    async def mock_write_long(write: MemoryWrite, *, pool: Any, **kwargs) -> UUID:
        written.append(write)
        return UUID(str(uuid.uuid4()))

    async def failing_reflect(**kwargs):
        raise RuntimeError("LLM API unavailable")

    with (
        patch("rova_agent.memory.store.write_long", side_effect=mock_write_long),
        patch("rova_agent.memory.learn._llm_reflect", side_effect=failing_reflect),
    ):
        from rova_agent.memory.learn import reflect_and_learn

        count = await reflect_and_learn(
            run_id=run_id,
            user_id=user_id,
            goal="f07_linkedin_interview",
            observations=observations,
            pool=MagicMock(),
        )

    # Should still write the correction fragment even if LLM failed
    correction_frags = [w for w in written if w.kind == MemoryKind.correction]
    assert len(correction_frags) >= 1, "Correction fragments must be written even if LLM fails"
    assert count >= 1
