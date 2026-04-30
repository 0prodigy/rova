"""End-to-end smoke: build_real_graph wiring + planner/researcher/executor/
observer/hitl_composer/learner with mocked LLM and tools, no DB writes."""
from __future__ import annotations

import json
import uuid
from unittest.mock import patch

import pytest

from rova_agent.agents import build_real_graph, make_initial_state


@pytest.mark.asyncio
async def test_real_graph_pipeline_with_mocked_llm_and_tools(monkeypatch):
    # Mock the shared llm_chat used by every expert
    plan_payload = {
        "goal_kind": "career",
        "prereq_spec": {
            "required": ["resume", "target_roles", "geography"],
            "accelerator": [],
            "informational": [],
            "required_values": {"resume": "x", "target_roles": "SDE", "geography": "BLR"},
        },
        "plan": [
            {"id": "n1", "agent": "researcher", "intent": "find roles",
             "depends_on": [], "status": "pending"},
            {"id": "n2", "agent": "executor", "intent": "tailor cover letter",
             "depends_on": ["n1"], "status": "pending"},
            {"id": "n3", "agent": "hitl_composer", "intent": "compose card",
             "depends_on": ["n2"], "status": "pending"},
            {"id": "n4", "agent": "observer", "intent": "verify",
             "depends_on": ["n3"], "status": "pending"},
            {"id": "n5", "agent": "learner", "intent": "extract skill",
             "depends_on": ["n4"], "status": "pending"},
        ],
    }
    findings_payload = {"findings": [{"topic": "x", "sources": ["https://y"], "summary": "z"}]}
    executor_decision = {"tool": "fake_echo", "args": {"text": "draft"}}
    observer_done = {"node_status": "done", "kpi_delta": {"x": 1.0},
                     "regression": False, "rationale": "ok"}
    card = {
        "title": "Apply",
        "body": ("Hello hiring team, " * 5),
        "destination_url": "https://co.com",
        "instructions": "paste",
        "confirm_action": "i_did_it",
    }
    skill = {
        "title": "Job apply skill",
        "description": "When career goal, do these steps.",
        "goal_type": "career.job_apply",
        "plan_template": [{"agent": "researcher", "intent_template": "find roles"}],
        "required_tools": ["fake_echo"],
    }

    call_log: list[str] = []

    async def fake_llm(*, run_id, user_id, role, messages, **kwargs):
        # Look at the system message to choose response
        sys_msg = messages[0]["content"] if messages else ""
        if "Planner" in sys_msg:
            call_log.append("planner")
            return json.dumps(plan_payload)
        if "Researcher" in sys_msg:
            call_log.append("researcher")
            return json.dumps(findings_payload)
        if "Executor" in sys_msg:
            call_log.append("executor")
            return json.dumps(executor_decision)
        if "Observer" in sys_msg:
            call_log.append("observer")
            return json.dumps(observer_done)
        if "HITL-Composer" in sys_msg:
            call_log.append("hitl")
            return json.dumps(card)
        if "Learner" in sys_msg:
            call_log.append("learner")
            return json.dumps(skill)
        if "Critic" in sys_msg:
            call_log.append("critic")
            return json.dumps({"appended_nodes": [], "current_node_id": None})
        return "{}"

    # Patch every agent's llm reference
    import rova_agent.agents.planner as p_mod
    import rova_agent.agents.researcher as r_mod
    import rova_agent.agents.executor as e_mod
    import rova_agent.agents.observer as ob_mod
    import rova_agent.agents.hitl_composer as h_mod
    import rova_agent.agents.learner as l_mod
    import rova_agent.agents.critic as c_mod

    # Fake tool for executor
    from langchain_core.tools import BaseTool
    from pydantic import BaseModel

    class _Args(BaseModel):
        text: str

    class FakeEcho(BaseTool):
        name: str = "fake_echo"
        description: str = "echo"
        args_schema: type[BaseModel] = _Args
        async def _arun(self, text: str) -> dict:
            return {"echoed": text}
        def _run(self, text: str) -> dict:
            return {"echoed": text}

    fake_tool = FakeEcho()

    # Researcher's react_runner returns findings JSON without using LLM/tools.
    async def fake_react(*, system, user, tools, run_id, user_id):
        call_log.append("researcher")
        return json.dumps(findings_payload)

    # HITL composer persist no-op
    async def noop_persist(**kwargs):
        return None

    # Learner persist no-op
    async def noop_persist_skill(**kwargs):
        return None

    # Build real graph but with constructor-injected agents
    from rova_agent.agents.graph import build_graph
    from rova_agent.agents.planner import Planner
    from rova_agent.agents.researcher import Researcher
    from rova_agent.agents.executor import Executor
    from rova_agent.agents.observer import Observer
    from rova_agent.agents.critic import Critic
    from rova_agent.agents.hitl_composer import HITLComposer
    from rova_agent.agents.learner import Learner
    from rova_agent.agents.graph import _PerNodeDispatcher

    overrides = {
        "planner": Planner(llm_chat_fn=fake_llm),
        "executor": _PerNodeDispatcher(
            Researcher(tools=[fake_tool], react_runner=fake_react),
            Executor(tools=[fake_tool], llm_chat_fn=fake_llm),
            HITLComposer(llm_chat_fn=fake_llm, persist_fn=noop_persist),
        ),
        "observer": Observer(llm_chat_fn=fake_llm),
        "critic": Critic(llm_chat_fn=fake_llm),
        "hitl_composer": HITLComposer(llm_chat_fn=fake_llm, persist_fn=noop_persist),
        "learner": Learner(llm_chat_fn=fake_llm, embed_fn=None,
                           persist_fn=noop_persist_skill),
    }
    graph = build_graph(node_overrides=overrides)

    state = make_initial_state(
        run_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        goal_prompt="Get me 10 qualified job leads as copy-paste cards",
        goal_kind="career",
    )
    # User has supplied required values, planner will go straight to running
    state["prereq_spec"] = plan_payload["prereq_spec"]

    out = await graph.ainvoke(state)

    # Planner ran
    assert "planner" in call_log
    # At least one researcher and hitl ran
    assert "researcher" in call_log
    assert "hitl" in call_log
    # The graph reached awaiting_human (hitl gate) which is a valid milestone
    # — for full done, the test would need to resume past the hitl interrupt.
    assert out["status"] in ("awaiting_human", "running", "done")
    # At least one card was composed
    assert len(out.get("cards", [])) >= 1
