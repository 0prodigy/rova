"""W2-T2 — happy-path tests for the 5 fleet goal kinds.

For each kind, exercise:
  1. Planner returns the deterministic plan (no LLM call).
  2. Executor honors the pre-set node.tool and uses the registered arg builder.
  3. Tool gets called with state-derived args (mocked tool returns).

Mocks LLMs everywhere; no DB or HTTP egress.
"""
from __future__ import annotations

import json
import uuid
from typing import Any

import pytest
from langchain_core.tools import BaseTool
from pydantic import BaseModel

from rova_agent.agents.executor import Executor
from rova_agent.agents.planner import Planner, DETERMINISTIC_GOAL_KINDS
from rova_agent.agents.state import make_initial_state


# ── Fake tools ───────────────────────────────────────────────────────────


class _AnyArgs(BaseModel):
    # Permissive — accept anything the arg builder passes. We don't need to
    # mirror each real tool's pydantic schema in tests.
    class Config:
        extra = "allow"


def _make_tool(name: str, ret: dict) -> BaseTool:
    class _Fake(BaseTool):
        # type annotations to satisfy BaseTool pydantic validation
        name: str = ""
        description: str = "fake"
        args_schema: type[BaseModel] = _AnyArgs
        _ret: dict = {}

        def _run(self, **kwargs: Any) -> dict:
            return self._ret

        async def _arun(self, **kwargs: Any) -> dict:
            return self._ret

    t = _Fake()
    object.__setattr__(t, "name", name)
    object.__setattr__(t, "_ret", ret)
    return t


# ── Planner: deterministic plans for each kind ───────────────────────────


@pytest.mark.parametrize(
    "kind",
    sorted(DETERMINISTIC_GOAL_KINDS),
)
@pytest.mark.asyncio
async def test_planner_emits_deterministic_plan_per_fleet_kind(kind: str):
    # LLM should NEVER be called for fleet kinds. If it is, fail loudly.
    async def fail_llm(**kwargs: Any) -> str:
        raise AssertionError("planner should not call LLM for fleet kinds")

    p = Planner(llm_chat_fn=fail_llm)

    # Provide all required values so the planner doesn't park at prereq_fix.
    rv_per_kind = {
        "creator_setup": {"voice_samples": ["i ship things weekly", "shipped not perfect"]},
        "creator_compose": {"topic": "shipping micro-saas", "platform": "linkedin"},
        "creator_adapt_post": {"source_text": "an old post", "target_platform": "x"},
        "creator_schedule_post": {
            "body": "ship it",
            "platform": "linkedin",
            "scheduled_for": "2099-01-01T00:00:00+00:00",
        },
        "portal_scan": {"target_roles": "applied ai engineer"},
    }

    state = make_initial_state(
        run_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        goal_prompt=f"a {kind} goal",
        goal_kind=kind,  # type: ignore[arg-type]
    )
    state["prereq_spec"]["required_values"] = rv_per_kind[kind]

    out = await p.run(state)
    assert out["goal_kind"] == kind
    plan = out["plan"]
    assert 4 <= len(plan) <= 20, f"{kind}: plan length {len(plan)} out of range"
    agents = {n["agent"] for n in plan}
    assert {"researcher", "executor", "hitl_composer", "observer"}.issubset(agents)
    # status is running because all required values are present
    assert out["status"] == "running"
    # Every executor node carries a tool field (the executor honors it).
    exec_nodes = [n for n in plan if n["agent"] == "executor"]
    assert exec_nodes, f"{kind}: no executor nodes"
    for n in exec_nodes:
        assert n.get("tool"), f"{kind}: node {n['id']} missing tool"


@pytest.mark.asyncio
async def test_planner_parks_for_missing_required_values():
    async def fail_llm(**kwargs: Any) -> str:
        raise AssertionError("planner should not call LLM for fleet kinds")

    p = Planner(llm_chat_fn=fail_llm)
    state = make_initial_state(
        run_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        goal_prompt="compose a post",
        goal_kind="creator_compose",  # type: ignore[arg-type]
    )
    # No required_values supplied
    out = await p.run(state)
    assert out["status"] == "awaiting_human"
    assert out["wait_reason"] == "prereq_fix"
    assert "topic" in (out.get("wait_ref") or "")


# ── Executor: honors pre-set node.tool with arg builders ────────────────


def _state_with_node(*, kind: str, node: dict, required_values: dict) -> dict:
    s = make_initial_state(
        run_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        goal_prompt=f"{kind} goal",
        goal_kind=kind,  # type: ignore[arg-type]
    )
    s["plan"] = [node]
    s["current_node_id"] = node["id"]
    s["prereq_spec"]["required_values"] = required_values
    return s


@pytest.mark.asyncio
async def test_executor_creator_setup_calls_brand_voice_analyze():
    bva_ret = {
        "ok": True,
        "name": "default",
        "profile": {
            "tone": "candid",
            "register": "first-person",
            "signature_phrases": ["ship it"],
            "banned_phrases": [],
            "persona_examples": ["i ship things"],
            "rationale": "ok",
        },
        "schema_version": "v1",
    }
    tool = _make_tool("brand_voice_analyze", bva_ret)

    async def fail_llm(**kwargs: Any) -> str:
        raise AssertionError("LLM picker should NOT run when node.tool is preset")

    e = Executor(tools=[tool], llm_chat_fn=fail_llm)
    state = _state_with_node(
        kind="creator_setup",
        node={
            "id": "n2", "agent": "executor",
            "intent": "Analyze brand-voice samples",
            "tool": "brand_voice_analyze", "depends_on": [], "status": "pending",
        },
        required_values={"voice_samples": ["i ship things weekly", "shipped not perfect"]},
    )
    out = await e.run(state)
    last = out["history"][-1]
    assert last["tool_call"]["tool"] == "brand_voice_analyze"
    assert last["outcome"]["ok"] is True
    assert last["outcome"]["value"]["profile"]["tone"] == "candid"
    # Args were derived from required_values
    assert last["tool_call"]["args"]["samples"] == [
        "i ship things weekly", "shipped not perfect",
    ]


@pytest.mark.asyncio
async def test_executor_creator_compose_calls_post_compose_with_state_args():
    pc_ret = {
        "schema_version": "v1",
        "drafts": {"linkedin": {"body": "a real draft", "hashtags": ["#ship"], "asset_spec": {}}},
        "errors": {},
        "ok": True,
    }
    tool = _make_tool("post_compose", pc_ret)

    async def fail_llm(**kwargs: Any) -> str:
        raise AssertionError("LLM picker should NOT run when node.tool is preset")

    e = Executor(tools=[tool], llm_chat_fn=fail_llm)
    state = _state_with_node(
        kind="creator_compose",
        node={
            "id": "n3", "agent": "executor", "intent": "Compose draft",
            "tool": "post_compose", "depends_on": [], "status": "pending",
        },
        required_values={"topic": "shipping a micro-saas", "platform": "linkedin"},
    )
    out = await e.run(state)
    last = out["history"][-1]
    assert last["tool_call"]["tool"] == "post_compose"
    assert last["outcome"]["ok"] is True
    args = last["tool_call"]["args"]
    assert args["topic"] == "shipping a micro-saas"
    assert args["platforms"] == ["linkedin"]


@pytest.mark.asyncio
async def test_executor_creator_adapt_post_carries_source_text():
    pc_ret = {"drafts": {"x": {"body": "adapted", "hashtags": [], "asset_spec": {}}}, "ok": True}
    tool = _make_tool("post_compose", pc_ret)

    async def fail_llm(**kwargs: Any) -> str:
        raise AssertionError

    e = Executor(tools=[tool], llm_chat_fn=fail_llm)
    state = _state_with_node(
        kind="creator_adapt_post",
        node={
            "id": "n3", "agent": "executor", "intent": "Adapt source",
            "tool": "post_compose", "depends_on": [], "status": "pending",
        },
        required_values={
            "source_text": "originally written for linkedin: long form thoughts",
            "target_platform": "x",
        },
    )
    out = await e.run(state)
    last = out["history"][-1]
    args = last["tool_call"]["args"]
    assert "Adapt the following post for x" in args["topic"]
    assert "originally written for linkedin" in args["topic"]
    assert args["platforms"] == ["x"]


@pytest.mark.asyncio
async def test_executor_creator_schedule_calls_creator_schedule():
    cs_ret = {
        "ok": True,
        "post_id": str(uuid.uuid4()),
        "scheduled_for": "2099-01-01T00:00:00+00:00",
        "platform": "linkedin",
        "copy_payload": {"platform": "linkedin", "body": "ship it",
                          "scheduled_for": "2099-01-01T00:00:00+00:00", "hashtags": []},
    }
    tool = _make_tool("creator_schedule", cs_ret)

    async def fail_llm(**kwargs: Any) -> str:
        raise AssertionError

    e = Executor(tools=[tool], llm_chat_fn=fail_llm)
    state = _state_with_node(
        kind="creator_schedule_post",
        node={
            "id": "n2", "agent": "executor", "intent": "Persist schedule",
            "tool": "creator_schedule", "depends_on": [], "status": "pending",
        },
        required_values={
            "body": "ship it",
            "platform": "linkedin",
            "scheduled_for": "2099-01-01T00:00:00+00:00",
        },
    )
    out = await e.run(state)
    last = out["history"][-1]
    assert last["tool_call"]["tool"] == "creator_schedule"
    assert last["outcome"]["ok"] is True
    assert last["outcome"]["value"]["scheduled_for"] == "2099-01-01T00:00:00+00:00"


@pytest.mark.asyncio
async def test_executor_portal_scan_calls_portals_scan():
    ps_ret = {
        "results": [
            {"company": "Anthropic", "company_id": "x", "jobs": [{"title": "engineer"}], "count": 1},
        ],
        "company_count": 1,
        "total_jobs": 1,
        "source": "portals_scan",
    }
    tool = _make_tool("portals_scan", ps_ret)

    async def fail_llm(**kwargs: Any) -> str:
        raise AssertionError

    e = Executor(tools=[tool], llm_chat_fn=fail_llm)
    state = _state_with_node(
        kind="portal_scan",
        node={
            "id": "n2", "agent": "executor", "intent": "Scan portals",
            "tool": "portals_scan", "depends_on": [], "status": "pending",
        },
        required_values={"target_roles": "applied ai engineer", "geography": "remote"},
    )
    out = await e.run(state)
    last = out["history"][-1]
    assert last["tool_call"]["tool"] == "portals_scan"
    assert last["outcome"]["ok"] is True
    assert last["outcome"]["value"]["total_jobs"] == 1
    args = last["tool_call"]["args"]
    assert args["query"] == "applied ai engineer"
    assert args["location"] == "remote"


@pytest.mark.asyncio
async def test_executor_falls_back_to_llm_pick_when_node_tool_missing():
    """Backwards compat: existing classic-kind plans without node.tool still use LLM pick."""
    tool = _make_tool("brand_voice_analyze", {"ok": True})

    async def fake_llm(**kwargs: Any) -> str:
        return json.dumps({"tool": "brand_voice_analyze", "args": {}})

    e = Executor(tools=[tool], llm_chat_fn=fake_llm)
    state = make_initial_state(
        run_id=str(uuid.uuid4()), user_id=str(uuid.uuid4()),
        goal_prompt="g", goal_kind="other",
    )
    state["plan"] = [{"id": "n1", "agent": "executor", "intent": "do something",
                      "depends_on": [], "status": "pending"}]
    state["current_node_id"] = "n1"
    out = await e.run(state)
    last = out["history"][-1]
    assert last["tool_call"]["tool"] == "brand_voice_analyze"
    assert last["outcome"]["ok"] is True
