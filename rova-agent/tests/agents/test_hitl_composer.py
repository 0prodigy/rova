from __future__ import annotations

import json

import pytest

from rova_agent.agents.hitl_composer import (
    CardSpecError,
    HITLComposer,
    _validate_card,
)
from rova_agent.agents.state import make_initial_state


def _good_card() -> dict:
    return {
        "title": "Apply: Senior SDE @ BigCo",
        "body": "Hi hiring team, I'm applying for the Senior SDE role. " * 5,
        "destination_url": "https://bigco.com/jobs/123",
        "instructions": "Open the URL, click Apply, paste the body.",
        "confirm_action": "i_did_it",
    }


@pytest.mark.asyncio
async def test_hitl_composer_persists_card_and_sets_approval_wait():
    persisted = {}

    async def fake_persist(*, card, run_id, user_id):
        persisted["card"] = card
        persisted["run_id"] = run_id

    async def fake_llm(**kwargs):
        return json.dumps(_good_card())

    h = HITLComposer(llm_chat_fn=fake_llm, persist_fn=fake_persist)
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="career")
    state["plan"] = [{"id": "n1", "agent": "hitl_composer", "intent": "compose card",
                       "depends_on": [], "status": "pending"}]
    state["current_node_id"] = "n1"
    out = await h.run(state)
    assert out["status"] == "awaiting_human"
    assert out["wait_reason"] == "approval"
    assert len(out["cards"]) == 1
    assert persisted["card"]["title"].startswith("Apply")
    assert out["wait_ref"] == out["cards"][0]["card_id"]


@pytest.mark.asyncio
async def test_hitl_composer_retries_on_invalid_then_succeeds():
    calls = {"n": 0}

    async def flaky_llm(**kwargs):
        calls["n"] += 1
        if calls["n"] == 1:
            return json.dumps({**_good_card(), "body": "too short"})  # < 50 chars
        return json.dumps(_good_card())

    async def fake_persist(*, card, run_id, user_id):
        return None

    h = HITLComposer(llm_chat_fn=flaky_llm, persist_fn=fake_persist)
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="g")
    state["plan"] = [{"id": "n1", "agent": "hitl_composer", "intent": "x",
                       "depends_on": [], "status": "pending"}]
    state["current_node_id"] = "n1"
    out = await h.run(state)
    assert calls["n"] == 2
    assert out["status"] == "awaiting_human"


@pytest.mark.asyncio
async def test_hitl_composer_fails_after_max_iters():
    async def bad_llm(**kwargs):
        return json.dumps({"title": "x", "body": "short", "instructions": "z",
                           "confirm_action": "i_did_it"})

    async def noop_persist(**kwargs):
        return None

    h = HITLComposer(llm_chat_fn=bad_llm, persist_fn=noop_persist)
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="g")
    state["plan"] = [{"id": "n1", "agent": "hitl_composer", "intent": "x",
                       "depends_on": [], "status": "pending"}]
    state["current_node_id"] = "n1"
    out = await h.run(state)
    assert out["status"] == "failed"


def test_validate_card_rejects_short_body():
    bad = {**_good_card(), "body": "tiny"}
    with pytest.raises(CardSpecError):
        _validate_card(bad)


def test_validate_card_rejects_bad_confirm_action():
    bad = {**_good_card(), "confirm_action": "yolo"}
    with pytest.raises(CardSpecError):
        _validate_card(bad)


def test_validate_card_rejects_long_instructions():
    bad = {**_good_card(), "instructions": "x" * 600}
    with pytest.raises(CardSpecError):
        _validate_card(bad)
