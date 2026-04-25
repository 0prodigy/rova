"""
rova_agent.tools.registry — Tool registry sub-package.

Public API:
    get_registry()        → ToolRegistry singleton
    list()                → list[dict] of all active tools
    register_local(cls)   → register a Tool subclass locally
    to_langchain_tool()   → convert Tool instance to LangChain BaseTool
"""

from rova_agent.tools.registry.base import Tool, ToolBase, ToolResult
from rova_agent.tools.registry.langchain_adapter import to_langchain_tool
from rova_agent.tools.registry.runtime import ToolRegistry, get_registry


def list() -> list[dict]:  # noqa: A001 — intentionally shadows builtin in this context
    """Return list of all active registered tools (delegates to singleton registry)."""
    return get_registry().list()


def register_local(tool_class: type[Tool]) -> None:
    """Register a tool class locally on the singleton registry."""
    get_registry().register_local(tool_class)


__all__ = [
    "Tool",
    "ToolBase",
    "ToolResult",
    "ToolRegistry",
    "get_registry",
    "list",
    "register_local",
    "to_langchain_tool",
]
