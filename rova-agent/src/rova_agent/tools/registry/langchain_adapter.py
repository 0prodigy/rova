"""
rova_agent.tools.registry.langchain_adapter — Adapt registry tools to LangChain BaseTool.

Converts a Rova Tool instance into a langchain_core.tools.BaseTool so it can be
consumed by LangGraph's ToolNode without modification.

Usage::

    from rova_agent.tools.registry.langchain_adapter import to_langchain_tool
    from rova_agent.tools.registry.runtime import get_registry
    from langgraph.prebuilt import ToolNode

    registry = get_registry()
    lc_tools = [to_langchain_tool(t, run_id=..., user_id=...) for _, t in registry._tools.items()]
    tool_node = ToolNode(lc_tools)
"""

from __future__ import annotations

import asyncio
import time
import uuid
from typing import Any, Type

from langchain_core.tools import BaseTool
from pydantic import BaseModel

from rova_agent.tools.protocol import Tool, ToolResult


class _RovaLangChainTool(BaseTool):
    """
    LangChain BaseTool wrapper around a Rova Tool instance.

    run_id and user_id are bound at construction time.  Each _arun call
    generates a fresh action_id for idempotency tracking.

    The tool delegates directly to Tool.invoke(); agent_observations writes
    happen in the dispatcher layer, not here.
    """

    # LangChain fields we populate from the Rova tool
    name: str
    description: str

    # Rova-specific bound context (not LangChain schema fields)
    _rova_tool: Tool
    _run_id: str
    _user_id: str

    # LangChain requires args_schema to be a Pydantic BaseModel type.
    # We set this after class definition via model_rebuild.
    args_schema: Type[BaseModel]  # type: ignore[assignment]

    def _run(self, *args: Any, **kwargs: Any) -> Any:
        """Synchronous run — delegates to async via event-loop bridging."""
        try:
            loop = asyncio.get_running_loop()
            # Already inside an async context — create a coroutine and schedule
            # This path is hit when LangChain calls _run from within an async context.
            import concurrent.futures

            future: concurrent.futures.Future[ToolResult] = concurrent.futures.Future()

            async def _async_run() -> None:
                result = await self._arun(**kwargs)
                future.set_result(result)

            loop.create_task(_async_run())
            # Can't block the event loop — return a coroutine instead
            return self._arun(**kwargs)
        except RuntimeError:
            # No running loop — safe to use asyncio.run
            return asyncio.run(self._arun(**kwargs))

    async def _arun(self, **kwargs: Any) -> dict[str, Any]:
        """Async run — validates kwargs and calls Rova Tool.invoke()."""
        action_id = str(uuid.uuid4())
        t0 = time.monotonic()

        try:
            validated_args = self._rova_tool.args_schema(**kwargs)
        except Exception as exc:
            elapsed = int((time.monotonic() - t0) * 1000)
            return {"ok": False, "error": f"validation_error: {exc}", "elapsed_ms": elapsed}

        result: ToolResult = await self._rova_tool.invoke(
            validated_args,
            run_id=self._run_id,
            user_id=self._user_id,
            action_id=action_id,
        )
        return result.model_dump()

    model_config = {"arbitrary_types_allowed": True}


def to_langchain_tool(
    tool: Tool,
    *,
    run_id: str = "",
    user_id: str = "",
) -> BaseTool:
    """
    Convert a Rova Tool instance to a LangChain BaseTool.

    Args:
        tool:    A registered Rova Tool instance.
        run_id:  Agent run UUID, bound to every invocation for tracing.
        user_id: User UUID, bound to every invocation for RLS / cost caps.

    Returns:
        A langchain_core.tools.BaseTool that LangGraph's ToolNode can consume.
    """
    lc_tool = _RovaLangChainTool(
        name=tool.name,
        description=tool.description,
        args_schema=tool.args_schema,
    )
    # Set private attributes after construction (bypasses Pydantic field validation)
    object.__setattr__(lc_tool, "_rova_tool", tool)
    object.__setattr__(lc_tool, "_run_id", run_id)
    object.__setattr__(lc_tool, "_user_id", user_id)
    return lc_tool
