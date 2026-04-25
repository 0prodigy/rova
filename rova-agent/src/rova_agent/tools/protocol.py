"""
rova_agent.tools.protocol — Tool and ToolResult base contracts (F2, owned by B1).

These are the ONLY canonical types for tool definition and tool results in Rova.
All tools in B2–B6 subclass Tool from here. The dispatcher (tools/dispatcher.py)
uses ToolResult as its return type.

Path: rova_agent/tools/protocol.py
"""

from __future__ import annotations

from typing import Any, ClassVar, Literal, Type

from pydantic import BaseModel


class ToolResult(BaseModel):
    """Structured return from any tool invocation.

    Fields:
        ok:         True on success; False on any error condition.
        value:      The tool's structured return payload; must be JSON-serialisable.
                    None on error.
        error:      Human-readable error message; None on success.
        elapsed_ms: Wall-clock time of the invocation in milliseconds.
    """

    ok: bool
    value: dict[str, Any] | None = None
    error: str | None = None
    elapsed_ms: int = 0


class Tool(BaseModel):
    """
    Base class for every Rova tool.

    Subclass this and set the ClassVars, then implement invoke().
    The registry (tools/registry/runtime.py) loads subclasses dynamically
    by importing implementation_path from the tool_registry DB table.

    ClassVars (set on the class, not the instance):
        name:                 Globally unique snake_case identifier.
        description:          ≤ 1 line; surfaced to the planner LLM.
        args_schema:          Pydantic model for validated input.
        requires_capability:  Optional capability flags; registry checks before dispatch.
        safe_class:           Hazard tier: read < write < side_effect.

    Example::

        from pydantic import BaseModel
        from rova_agent.tools.protocol import Tool, ToolResult

        class EchoArgs(BaseModel):
            message: str

        class EchoTool(Tool):
            name = "echo"
            description = "Return the input message unchanged."
            args_schema = EchoArgs
            safe_class = "read"

            async def invoke(
                self,
                args: BaseModel,
                *,
                run_id: str,
                user_id: str,
                action_id: str,
            ) -> ToolResult:
                import time
                t0 = time.monotonic()
                return ToolResult(
                    ok=True,
                    value={"message": args.message},
                    elapsed_ms=int((time.monotonic() - t0) * 1000),
                )
    """

    name: ClassVar[str]
    description: ClassVar[str]
    args_schema: ClassVar[Type[BaseModel]]
    requires_capability: ClassVar[list[str]] = []
    safe_class: ClassVar[Literal["read", "write", "side_effect"]] = "read"

    async def invoke(
        self,
        args: BaseModel,
        *,
        run_id: str,
        user_id: str,
        action_id: str,
    ) -> ToolResult:
        """Execute the tool with validated args. Must be overridden by every subclass.

        Default implementation returns an error result. Concrete tools MUST override this.
        """
        return ToolResult(ok=False, error=f"{self.__class__.__name__} does not implement invoke()")

    model_config = {"arbitrary_types_allowed": True}
