"""
tests/tools/test_collection.py — Static TOOLS collection contract tests.

Verifies that:
1. All items in TOOLS are BaseTool instances.
2. TOOLS has at least 8 tools (the 3 HITL + 5 git tools).
3. Expected tool names are present.
4. get_tools() returns a list of BaseTool instances.
5. TOOLS can be passed to create_react_agent without error (smoke).
"""

from __future__ import annotations

from typing import Any, List, Optional, Sequence

import pytest
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langchain_core.tools import BaseTool


class FakeBindToolsModel(BaseChatModel):
    """
    Minimal fake chat model that supports bind_tools().

    Used to smoke-test create_react_agent(model, TOOLS) without a live LLM.
    bind_tools() returns self so the reference is unchanged; the model is never
    actually invoked in the structural smoke test.
    """

    def _generate(
        self,
        messages: List[BaseMessage],
        stop: Optional[List[str]] = None,
        run_manager: Any = None,
        **kwargs: Any,
    ) -> ChatResult:
        return ChatResult(
            generations=[ChatGeneration(message=AIMessage(content="done"))]
        )

    @property
    def _llm_type(self) -> str:
        return "fake-bind-tools"

    def bind_tools(
        self,
        tools: Sequence[Any],
        **kwargs: Any,
    ) -> "FakeBindToolsModel":
        """No-op — returns self so create_react_agent can wire the tool node."""
        return self


def test_all_tools_are_base_tool_instances():
    """Every item in TOOLS must be a BaseTool instance."""
    from rova_agent.tools import TOOLS

    for tool in TOOLS:
        assert isinstance(tool, BaseTool), (
            f"Expected BaseTool instance, got {type(tool).__name__}: {tool!r}"
        )


def test_tools_count_at_least_8():
    """TOOLS list must have at least 8 entries (3 HITL + 5 git)."""
    from rova_agent.tools import TOOLS

    assert len(TOOLS) >= 8, f"Expected >= 8 tools, got {len(TOOLS)}: {[t.name for t in TOOLS]}"


def test_expected_tool_names_present():
    """All 8 expected tool names are in TOOLS."""
    from rova_agent.tools import TOOLS

    tool_names = {t.name for t in TOOLS}
    expected = {
        "ask_user",
        "record_outcome",
        "request_skill",
        "git_branch",
        "git_commit",
        "git_push",
        "gh_pr_create",
        "gh_pr_status",
    }
    missing = expected - tool_names
    assert not missing, f"Missing tools from TOOLS: {missing}"


def test_get_tools_returns_list():
    """get_tools() returns a list of BaseTool instances."""
    from rova_agent.tools import get_tools

    tools = get_tools()
    assert isinstance(tools, list)
    assert len(tools) >= 8
    for t in tools:
        assert isinstance(t, BaseTool)


def test_create_react_agent_accepts_tools():
    """
    Smoke test: TOOLS can be passed to LangGraph's create_react_agent without error.

    Uses FakeBindToolsModel to satisfy the bind_tools requirement without a live LLM.
    This verifies the structural wiring: model.bind_tools(TOOLS) + ToolNode(TOOLS).
    """
    from rova_agent.tools import TOOLS
    from langgraph.prebuilt import create_react_agent

    model = FakeBindToolsModel()
    # create_react_agent wires the tool node and state graph — structural check only
    graph = create_react_agent(model, TOOLS)
    assert graph is not None
