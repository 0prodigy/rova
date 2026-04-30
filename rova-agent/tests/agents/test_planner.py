"""C2 Planner tests — mock the LLM, exercise validation paths."""
from __future__ import annotations

import json
import uuid

import pytest

from rova_agent.agents.planner import Planner, PlannerError, _validate_plan, _validate_prereq_spec
from rova_agent.agents.state import make_initial_state


def _good_career_plan() -> dict:
    return {
        "goal_kind": "career",
        "prereq_spec": {
            "required": ["resume", "target_roles", "geography"],
            "accelerator": ["linkedin_oauth"],
            "informational": ["industry_trends"],
        },
        "plan": [
            {"id": "n1", "agent": "researcher", "intent": "find 10 SDE roles in Bangalore",
             "depends_on": [], "status": "pending"},
            {"id": "n2", "agent": "executor", "intent": "tailor cover letters",
             "depends_on": ["n1"], "status": "pending"},
            {"id": "n3", "agent": "hitl_composer", "intent": "build copy-paste cards",
             "depends_on": ["n2"], "status": "pending"},
            {"id": "n4", "agent": "observer", "intent": "verify outputs",
             "depends_on": ["n3"], "status": "pending"},
            {"id": "n5", "agent": "learner", "intent": "extract skill",
             "depends_on": ["n4"], "status": "pending"},
        ],
    }


@pytest.mark.asyncio
async def test_planner_emits_valid_career_plan():
    captured = {}

    async def fake_llm(*, run_id, user_id, role, messages, **kwargs):
        captured["role"] = role
        return json.dumps(_good_career_plan())

    p = Planner(llm_chat_fn=fake_llm)
    state = make_initial_state(
        run_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        goal_prompt="Get me 10 qualified job leads as copy-paste cards",
        goal_kind="career",
    )
    out = await p.run(state)
    assert captured["role"] == "rova-plan"
    assert out["goal_kind"] == "career"
    assert {"resume", "target_roles", "geography"}.issubset(out["prereq_spec"]["required"])
    assert len(out["plan"]) == 5
    assert out["plan"][0]["agent"] == "researcher"
    assert any(n["agent"] == "hitl_composer" for n in out["plan"])
    # No required values yet → planner asks for them
    assert out["status"] == "awaiting_human"
    assert out["wait_reason"] == "prereq_fix"


@pytest.mark.asyncio
async def test_planner_proceeds_when_required_values_supplied():
    async def fake_llm(**kwargs):
        return json.dumps(_good_career_plan())

    p = Planner(llm_chat_fn=fake_llm)
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="job leads", goal_kind="career")
    state["prereq_spec"] = {
        "required": ["resume", "target_roles", "geography"],
        "accelerator": [],
        "informational": [],
        "required_values": {"resume": "...", "target_roles": "SDE", "geography": "BLR"},
    }
    out = await p.run(state)
    assert out["status"] == "running"
    assert out["wait_reason"] is None


@pytest.mark.asyncio
async def test_planner_retries_on_bad_json_then_succeeds():
    calls = {"n": 0}

    async def fake_llm(**kwargs):
        calls["n"] += 1
        if calls["n"] == 1:
            return "this is not json"
        return json.dumps(_good_career_plan())

    p = Planner(llm_chat_fn=fake_llm)
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="x", goal_kind="career")
    out = await p.run(state)
    assert calls["n"] == 2
    assert out["status"] in ("running", "awaiting_human")
    assert out["plan"]


@pytest.mark.asyncio
async def test_planner_fails_after_max_iters():
    async def fake_llm(**kwargs):
        return "{not_valid"

    p = Planner(llm_chat_fn=fake_llm)
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="x", goal_kind="career")
    out = await p.run(state)
    assert out["status"] == "failed"
    assert "planner failed" in (out["last_error"] or "")


def test_validate_plan_rejects_short_plan():
    with pytest.raises(PlannerError):
        _validate_plan([{"id": "n1", "agent": "executor", "intent": "x", "depends_on": [], "status": "pending"}])


def test_validate_plan_rejects_unknown_agent():
    plan = _good_career_plan()["plan"]
    plan[0]["agent"] = "bogus"
    with pytest.raises(PlannerError):
        _validate_plan(plan)


def test_validate_plan_rejects_dangling_dep():
    plan = _good_career_plan()["plan"]
    plan[1]["depends_on"] = ["nope"]
    with pytest.raises(PlannerError):
        _validate_plan(plan)


def test_career_prereq_required_keys_enforced():
    with pytest.raises(PlannerError):
        _validate_prereq_spec(
            {"required": ["resume"], "accelerator": [], "informational": []},
            "career",
        )
