"""
C1 smoke test: build_graph() compiles, runs end-to-end with stubs, transitions
to status="done", and supports interrupt/resume.
"""
from __future__ import annotations

import uuid

import pytest
from langgraph.checkpoint.memory import MemorySaver
from langgraph.types import Command

from rova_agent.agents import (
    BaseExpertAgent,
    GoalState,
    build_graph,
    make_initial_state,
)


@pytest.mark.asyncio
async def test_graph_compiles_and_runs_stub_pipeline():
    graph = build_graph()
    assert graph is not None

    state = make_initial_state(
        run_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        goal_prompt="echo hi",
        goal_kind="other",
    )
    final = await graph.ainvoke(state)
    assert final["status"] == "done"
    assert final["tick"] >= 1
    # All plan nodes terminal
    assert all(n["status"] in ("done", "failed", "partial") for n in final["plan"])


@pytest.mark.asyncio
async def test_graph_intake_interrupt_and_resume():
    """When state.wait_reason='intake' on entry, intake node interrupts; resume
    with answers continues to done."""
    checkpointer = MemorySaver()
    graph = build_graph(checkpointer=checkpointer)

    state = make_initial_state(
        run_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        goal_prompt="career goal",
        goal_kind="career",
    )
    state["wait_reason"] = "intake"
    state["wait_ref"] = "ref-1"

    config = {"configurable": {"thread_id": state["run_id"]}}
    out = await graph.ainvoke(state, config=config)

    # Should have interrupted
    assert "__interrupt__" in out

    # Resume with answers
    answers = {"required": ["resume", "roles", "geo"], "accelerator": [], "informational": []}
    final = await graph.ainvoke(Command(resume=answers), config=config)
    assert final["status"] == "done"
    assert final["prereq_spec"]["required"] == ["resume", "roles", "geo"]


@pytest.mark.asyncio
async def test_base_expert_agent_callable_and_returns_partial():
    class Fake(BaseExpertAgent):
        name = "fake"
        role = "rova-exec"

        async def run(self, state: GoalState) -> GoalState:
            return {**state, "status": "running"}

    fake = Fake()
    s = make_initial_state(run_id="r", user_id="u", goal_prompt="g")
    out = await fake(s)
    assert out["status"] == "running"


@pytest.mark.asyncio
async def test_graph_node_overrides_replace_default():
    """build_graph(node_overrides={...}) wires real agents in place of stubs."""
    seen = {}

    class CapturePlanner(BaseExpertAgent):
        name = "capture"
        role = "rova-plan"

        async def run(self, state: GoalState) -> GoalState:
            seen["called"] = True
            plan = [{"id": "x1", "agent": "executor", "intent": "x",
                     "depends_on": [], "status": "pending"}]
            return {**state, "plan": plan, "current_node_id": "x1", "status": "running"}

    graph = build_graph(node_overrides={"planner": CapturePlanner()})
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="g")
    final = await graph.ainvoke(state)
    assert seen.get("called") is True
    assert final["status"] == "done"
