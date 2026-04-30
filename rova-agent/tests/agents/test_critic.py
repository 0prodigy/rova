from __future__ import annotations

import json

import pytest

from rova_agent.agents.critic import Critic, CriticError, _validate_appended
from rova_agent.agents.state import make_initial_state


@pytest.mark.asyncio
async def test_critic_appends_nodes_and_updates_current():
    async def fake(**kwargs):
        return json.dumps({
            "appended_nodes": [
                {"id": "n_alt1", "agent": "researcher", "intent": "alt approach",
                 "depends_on": [], "status": "pending"},
                {"id": "n_alt2", "agent": "executor", "intent": "alt do",
                 "depends_on": ["n_alt1"], "status": "pending"},
            ],
            "current_node_id": "n_alt1",
            "wait_reason": None,
        })

    c = Critic(llm_chat_fn=fake)
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="g")
    state["plan"] = [{"id": "n1", "agent": "executor", "intent": "x",
                      "depends_on": [], "status": "pending"}]
    state["current_node_id"] = "n1"
    out = await c.run(state)
    assert len(out["plan"]) == 3
    assert out["current_node_id"] == "n_alt1"
    assert out["status"] == "running"
    # Failing node marked failed
    assert out["plan"][0]["status"] == "failed"


@pytest.mark.asyncio
async def test_critic_sets_replan_confirm_wait():
    async def fake(**kwargs):
        return json.dumps({
            "appended_nodes": [
                {"id": "ax", "agent": "researcher", "intent": "z",
                 "depends_on": [], "status": "pending"}
            ],
            "current_node_id": "ax",
            "wait_reason": "replan_confirm",
        })

    c = Critic(llm_chat_fn=fake)
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="g")
    state["plan"] = [{"id": "n1", "agent": "executor", "intent": "x",
                      "depends_on": [], "status": "pending"}]
    state["current_node_id"] = "n1"
    out = await c.run(state)
    assert out["status"] == "awaiting_human"
    assert out["wait_reason"] == "replan_confirm"


@pytest.mark.asyncio
async def test_critic_fails_after_retries_on_bad_json():
    async def fake(**kwargs):
        return "{nope"

    c = Critic(llm_chat_fn=fake)
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="g")
    state["plan"] = [{"id": "n1", "agent": "executor", "intent": "x",
                      "depends_on": [], "status": "pending"}]
    state["current_node_id"] = "n1"
    out = await c.run(state)
    assert out["status"] == "failed"


def test_validate_appended_rejects_collisions():
    with pytest.raises(CriticError):
        _validate_appended(
            [{"id": "n1", "agent": "executor", "intent": "x",
              "depends_on": [], "status": "pending"}],
            existing_ids={"n1"},
        )


def test_validate_appended_rejects_dangling_dep():
    with pytest.raises(CriticError):
        _validate_appended(
            [{"id": "nx", "agent": "executor", "intent": "x",
              "depends_on": ["does_not_exist"], "status": "pending"}],
            existing_ids={"n1"},
        )
