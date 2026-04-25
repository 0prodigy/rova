#!/usr/bin/env python
"""
scripts/smoke-react-agent.py — Verify TOOLS list integrates with LangGraph.

Per T-P1v3 deliverable 7: confirms the static TOOLS collection is structurally
valid for LangGraph (ToolNode + create_react_agent pathway).

Exit 0 on success, 1 on failure.

Usage:
    cd rova-agent && uv run python ../scripts/smoke-react-agent.py
"""

from __future__ import annotations

import sys
from typing import Any, List, Optional, Sequence


def _make_fake_model():
    """
    Return a minimal fake chat model that supports bind_tools().

    Defined here (not imported from tests/) so the smoke script has no
    test-infrastructure dependency.
    """
    from langchain_core.language_models.chat_models import BaseChatModel
    from langchain_core.messages import AIMessage, BaseMessage
    from langchain_core.outputs import ChatGeneration, ChatResult

    class FakeBindToolsModel(BaseChatModel):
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

        def bind_tools(self, tools: Sequence[Any], **kwargs: Any) -> "FakeBindToolsModel":
            return self

    return FakeBindToolsModel()


def main() -> int:
    try:
        from rova_agent.tools import TOOLS, get_tools
        from langchain_core.tools import BaseTool
    except ImportError as exc:
        print(f"FAIL: import error: {exc}", file=sys.stderr)
        return 1

    # 1. TOOLS is a list of BaseTool instances
    print(f"TOOLS count: {len(TOOLS)}")
    for tool in TOOLS:
        if not isinstance(tool, BaseTool):
            print(f"FAIL: {tool!r} is not a BaseTool instance", file=sys.stderr)
            return 1
        print(f"  - {tool.name}: {tool.description[:60]}...")

    expected_names = {
        "ask_user", "record_outcome", "request_skill",
        "git_branch", "git_commit", "git_push",
        "gh_pr_create", "gh_pr_status",
    }
    actual_names = {t.name for t in TOOLS}
    missing = expected_names - actual_names
    if missing:
        print(f"FAIL: missing tools: {missing}", file=sys.stderr)
        return 1

    # 2. get_tools() returns same list
    tools2 = get_tools()
    if len(tools2) != len(TOOLS):
        print(f"FAIL: get_tools() returned {len(tools2)}, expected {len(TOOLS)}", file=sys.stderr)
        return 1

    # 3. ToolNode accepts the list (primary LangGraph integration point)
    try:
        from langgraph.prebuilt import ToolNode
        node = ToolNode(TOOLS)
        print(f"\nToolNode constructed successfully with {len(TOOLS)} tools.")
    except Exception as exc:
        print(f"FAIL: ToolNode construction failed: {exc}", file=sys.stderr)
        return 1

    # 4. create_react_agent accepts the list (full wiring smoke)
    try:
        from langgraph.prebuilt import create_react_agent
        model = _make_fake_model()
        graph = create_react_agent(model, TOOLS)
        if graph is None:
            print("FAIL: create_react_agent returned None", file=sys.stderr)
            return 1
        print("create_react_agent constructed successfully.")
    except Exception as exc:
        print(f"FAIL: create_react_agent failed: {exc}", file=sys.stderr)
        return 1

    # 5. Verify args_schema on each tool (required for bind_tools in production)
    for tool in TOOLS:
        if tool.args_schema is None:
            print(f"FAIL: {tool.name}.args_schema is None", file=sys.stderr)
            return 1
        try:
            schema = tool.args_schema.model_json_schema()
            if not isinstance(schema, dict):
                print(f"FAIL: {tool.name}.args_schema.model_json_schema() not a dict", file=sys.stderr)
                return 1
        except Exception as exc:
            print(f"FAIL: {tool.name}.args_schema.model_json_schema() raised: {exc}", file=sys.stderr)
            return 1

    print("\nAll checks passed. TOOLS list is structurally valid for LangGraph.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
