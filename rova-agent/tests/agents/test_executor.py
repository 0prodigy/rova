"""C4 Executor tests — fake tools + fake LLM picker."""
from __future__ import annotations

import json
from typing import Any

import pytest
from langchain_core.tools import BaseTool
from pydantic import BaseModel

from rova_agent.agents.executor import Executor, _is_transient
from rova_agent.agents.state import make_initial_state


class _EchoArgs(BaseModel):
    text: str


class FakeEchoTool(BaseTool):
    name: str = "fake_echo"
    description: str = "echo the text back"
    args_schema: type[BaseModel] = _EchoArgs

    async def _arun(self, text: str) -> dict:
        return {"echoed": text}

    def _run(self, text: str) -> dict:
        return {"echoed": text}


class FlakyToolArgs(BaseModel):
    pass


class FlakyTool(BaseTool):
    name: str = "flaky"
    description: str = "fails twice with 503 then succeeds"
    args_schema: type[BaseModel] = FlakyToolArgs
    calls: int = 0

    async def _arun(self) -> dict:
        # bypass pydantic immutability via object.__setattr__
        object.__setattr__(self, "calls", self.calls + 1)
        if self.calls < 3:
            raise RuntimeError("503 service unavailable")
        return {"ok": True, "calls": self.calls}

    def _run(self) -> dict:
        return self._arun()


class HardFailTool(BaseTool):
    name: str = "hard_fail"
    description: str = "always 400 validation"
    args_schema: type[BaseModel] = FlakyToolArgs

    async def _arun(self) -> dict:
        raise ValueError("400 invalid request")

    def _run(self) -> dict:
        raise ValueError("400 invalid request")


def _make_state_with_node(intent: str = "echo hi", tick_budget: int = 40):
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="g",
                                tick_budget=tick_budget)
    state["plan"] = [{"id": "n1", "agent": "executor", "intent": intent,
                      "depends_on": [], "status": "pending"}]
    state["current_node_id"] = "n1"
    return state


@pytest.mark.asyncio
async def test_executor_picks_tool_invokes_records_outcome():
    tool = FakeEchoTool()

    async def fake_llm(**kwargs):
        return json.dumps({"tool": "fake_echo", "args": {"text": "hi"}})

    e = Executor(tools=[tool], llm_chat_fn=fake_llm)
    out = await e.run(_make_state_with_node())
    assert out["tick"] == 1
    last = out["history"][-1]
    assert last["agent"] == "executor"
    assert last["tool_call"]["tool"] == "fake_echo"
    assert last["outcome"]["ok"] is True
    assert last["outcome"]["value"] == {"echoed": "hi"}


@pytest.mark.asyncio
async def test_executor_retries_transient_errors_then_succeeds():
    flaky = FlakyTool()

    async def fake_llm(**kwargs):
        return json.dumps({"tool": "flaky", "args": {}})

    e = Executor(tools=[flaky], llm_chat_fn=fake_llm)
    e.backoff_seconds = (0.0, 0.0)  # speed up test
    out = await e.run(_make_state_with_node())
    last = out["history"][-1]
    assert last["outcome"]["ok"] is True
    assert flaky.calls == 3


@pytest.mark.asyncio
async def test_executor_does_not_retry_permanent_400():
    tool = HardFailTool()

    async def fake_llm(**kwargs):
        return json.dumps({"tool": "hard_fail", "args": {}})

    e = Executor(tools=[tool], llm_chat_fn=fake_llm)
    e.backoff_seconds = (0.0, 0.0)
    out = await e.run(_make_state_with_node())
    last = out["history"][-1]
    assert last["outcome"]["ok"] is False
    assert "400" in (last["outcome"]["error"] or "")


@pytest.mark.asyncio
async def test_executor_marks_blocked_when_tick_budget_exceeded():
    tool = FakeEchoTool()

    async def fake_llm(**kwargs):
        return json.dumps({"tool": "fake_echo", "args": {"text": "x"}})

    state = _make_state_with_node(tick_budget=1)
    e = Executor(tools=[tool], llm_chat_fn=fake_llm)
    out = await e.run(state)
    assert out["tick"] == 1
    assert out["status"] == "blocked"
    assert out["wait_reason"] == "replan_confirm"


@pytest.mark.asyncio
async def test_executor_handles_unknown_tool_gracefully():
    tool = FakeEchoTool()

    async def fake_llm(**kwargs):
        return json.dumps({"tool": "doesnt_exist", "args": {}})

    e = Executor(tools=[tool], llm_chat_fn=fake_llm)
    out = await e.run(_make_state_with_node())
    last = out["history"][-1]
    assert last["outcome"]["ok"] is False
    assert "unknown_tool" in (last["outcome"]["error"] or "")


def test_is_transient_classifier():
    assert _is_transient("connection timed out")
    assert _is_transient("Got 503 service unavailable")
    assert not _is_transient("400 bad request")
    assert not _is_transient(None)
