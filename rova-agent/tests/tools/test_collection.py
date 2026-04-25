"""
tests/tools/test_collection.py — Static TOOLS collection contract tests.

Verifies that:
1. All items in TOOLS are BaseTool instances.
2. TOOLS has at least 8 tools (the 3 HITL + 5 git tools).
3. Expected tool names are present.
4. TOOLS can be passed to create_react_agent without error (smoke).
"""

from __future__ import annotations

import pytest
from langchain_core.tools import BaseTool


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


def test_tool_node_accepts_tools():
    """
    Smoke test: TOOLS can be passed to LangGraph's ToolNode without error.

    ToolNode is the primary LangGraph integration point for tool collections.
    create_react_agent also accepts the list but requires a model with bind_tools
    support (not available in langchain_core.language_models.fake).
    """
    from rova_agent.tools import TOOLS
    from langgraph.prebuilt import ToolNode

    # ToolNode construction is the structural validity check — no exceptions
    node = ToolNode(TOOLS)
    assert node is not None
