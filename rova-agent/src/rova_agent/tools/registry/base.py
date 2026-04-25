"""
rova_agent.tools.registry.base — Registry-specific tool contract.

This module provides Tool and ToolResult re-exported from the canonical
rova_agent.tools.protocol location, plus the registry-extended Tool subclass
that carries the additional ClassVars the registry DB row maps to
(version, category, sandbox_required, auth_keys).

Downstream code (B2–B6 tools, agents) should import from:
    rova_agent.tools.protocol       — for the core Tool/ToolResult contract
    rova_agent.tools.registry.base  — for the registry-extended ToolBase

The registry itself (runtime.py) works with ToolBase so it can record version,
category, sandbox_required, and auth_keys without the dispatcher needing to know.
"""

from __future__ import annotations

from typing import Any, ClassVar, Literal, Type

from pydantic import BaseModel

# Re-export canonical types so callers that import from here still work.
from rova_agent.tools.protocol import Tool, ToolResult

__all__ = ["Tool", "ToolResult", "ToolBase"]


class ToolBase(Tool):
    """
    Extended base for tools that register with the Rova tool registry.

    Adds registry metadata ClassVars on top of Tool:
        version:          Semver string, e.g. "1.0.0".
        category:         One of shell|file|web|memory|hitl|git|custom.
        sandbox_required: Whether the tool must run inside a sandboxed container.
        auth_keys:        Env-var names whose presence is required before invoke.

    B2–B6 tools subclass ToolBase (not Tool) so they appear correctly in the
    registry browser and DB seed.
    """

    version: ClassVar[str] = "1.0.0"
    category: ClassVar[Literal["shell", "file", "web", "memory", "hitl", "git", "custom"]] = (
        "custom"
    )
    sandbox_required: ClassVar[bool] = True
    auth_keys: ClassVar[list[str]] = []
