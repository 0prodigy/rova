from __future__ import annotations

import json

import pytest

from rova_agent.agents.observer import Observer
from rova_agent.agents.state import make_initial_state


def _state_with_executor_step(*, ok: bool, value=None, intent="x"):
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="g")
    state["plan"] = [{"id": "n1", "agent": "executor", "intent": intent,
                      "depends_on": [], "status": "pending"}]
    state["current_node_id"] = "n1"
    state["history"] = [{
        "step_id": "executor-0", "agent": "executor", "thought": "x",
        "tool_call": {"tool": "fake", "args": {}, "action_id": "a", "issued_at": "t"},
        "outcome": {"action_id": "a", "ok": ok, "value": value or {"r": "ok"},
                     "error": None if ok else "boom", "elapsed_ms": 5},
        "kpi_delta": {}, "ts": "t",
    }]
    return state


@pytest.mark.asyncio
async def test_observer_marks_done_on_successful_outcome():
    async def fake(**kwargs):
        return json.dumps({"node_status": "done", "kpi_delta": {"x": 1.0},
                           "regression": False, "rationale": "ok"})

    obs = Observer(llm_chat_fn=fake)
    state = _state_with_executor_step(ok=True)
    out = await obs.run(state)
    plan_node = out["plan"][0]
    assert plan_node["status"] == "done"
    assert out["status"] == "done"
    last = out["history"][-1]
    assert last["agent"] == "observer"
    assert last["outcome"]["value"]["node_status"] == "done"


@pytest.mark.asyncio
async def test_observer_marks_partial_on_empty_value_via_llm():
    async def fake(**kwargs):
        return json.dumps({"node_status": "partial", "kpi_delta": {},
                           "regression": False, "rationale": "empty"})

    obs = Observer(llm_chat_fn=fake)
    state = _state_with_executor_step(ok=True, value={})
    out = await obs.run(state)
    assert out["plan"][0]["status"] == "partial"
    assert out["status"] != "done"


@pytest.mark.asyncio
async def test_observer_short_circuits_on_failed_outcome():
    async def should_not_be_called(**kwargs):
        raise AssertionError("LLM should not be called for ok=false")

    obs = Observer(llm_chat_fn=should_not_be_called)
    state = _state_with_executor_step(ok=False)
    out = await obs.run(state)
    assert out["plan"][0]["status"] == "failed"


@pytest.mark.asyncio
async def test_observer_flags_discard_branch_after_two_partials():
    async def fake(**kwargs):
        return json.dumps({"node_status": "partial", "kpi_delta": {},
                           "regression": True, "rationale": "no progress"})

    obs = Observer(llm_chat_fn=fake)
    state = _state_with_executor_step(ok=True)
    # First observer pass: 1 partial
    out1 = await obs.run(state)
    # Replay an executor step then observe again
    out1["history"].append(state["history"][0])
    out2 = await obs.run(out1)
    last = out2["history"][-1]
    assert last["outcome"]["value"]["discard_branch"] is True
    assert out2["status"] == "blocked"


@pytest.mark.asyncio
async def test_observer_picks_next_pending_node_after_done():
    async def fake(**kwargs):
        return json.dumps({"node_status": "done", "kpi_delta": {},
                           "regression": False, "rationale": "ok"})

    obs = Observer(llm_chat_fn=fake)
    state = _state_with_executor_step(ok=True)
    state["plan"].append({"id": "n2", "agent": "executor", "intent": "y",
                           "depends_on": ["n1"], "status": "pending"})
    out = await obs.run(state)
    assert out["current_node_id"] == "n2"
    assert out["status"] != "done"
