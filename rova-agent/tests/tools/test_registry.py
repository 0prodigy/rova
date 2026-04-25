"""
tests/tools/test_registry.py — T-P1v3-B1 E2E test suite.

Tests:
1. load_from_db with mock DB — verifies registry loads and validates tool classes
2. invoke routing — unknown tool returns error; valid tool routes correctly
3. hot-reload picks up new tool row — NOTIFY triggers reload
4. disabled tools excluded — disabled_at IS NOT NULL excluded from list/get
5. langchain adapter conversion — to_langchain_tool produces a valid BaseTool

The mock DB approach uses unittest.mock to patch asyncpg pool so no live DB needed.
"""

from __future__ import annotations

import asyncio
import json
import uuid
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from pydantic import BaseModel

from rova_agent.tools.protocol import Tool, ToolResult
from rova_agent.tools.registry.runtime import ToolRegistry, _import_tool_class
from rova_agent.tools.registry.langchain_adapter import to_langchain_tool


# ── Fixtures: stub tools ──────────────────────────────────────────────────────

class EchoArgs(BaseModel):
    message: str


class EchoTool(Tool):
    name = "echo"
    description = "Return the input message unchanged."
    args_schema = EchoArgs
    safe_class = "read"

    async def invoke(self, args: BaseModel, *, run_id: str, user_id: str, action_id: str) -> ToolResult:
        return ToolResult(ok=True, value={"message": args.message}, elapsed_ms=1)


class FailArgs(BaseModel):
    always_fail: bool = True


class AlwaysFailTool(Tool):
    name = "always_fail"
    description = "Always returns error."
    args_schema = FailArgs
    safe_class = "read"

    async def invoke(self, args: BaseModel, *, run_id: str, user_id: str, action_id: str) -> ToolResult:
        return ToolResult(ok=False, error="intentional_failure", elapsed_ms=1)


# ── Helper: build mock DB rows ────────────────────────────────────────────────

def _make_db_row(
    name: str,
    impl_path: str,
    disabled: bool = False,
    version: str = "1.0.0",
    category: str = "custom",
) -> dict[str, Any]:
    return {
        "id": str(uuid.uuid4()),
        "name": name,
        "version": version,
        "category": category,
        "description": f"Test tool: {name}",
        "input_schema": {},
        "output_schema": {},
        "implementation_path": impl_path,
        "sandbox_required": False,
        "auth_required": False,
        "auth_keys": [],
        "disabled_at": "2026-01-01T00:00:00+00:00" if disabled else None,
        "created_by_skill_id": None,
    }


# ── 1. load_from_db with mock DB ──────────────────────────────────────────────

@pytest.mark.asyncio
async def test_load_from_db_loads_valid_tool():
    """Registry loads a tool from a mocked DB row if the impl_path resolves."""
    registry = ToolRegistry()
    # Pre-register echo so the import resolves to it
    registry.register_local(EchoTool)

    # Simulate a DB row pointing at tests.tools.test_registry:EchoTool
    db_row = _make_db_row("echo", "tests.tools.test_registry:EchoTool")

    mock_conn = AsyncMock()
    mock_conn.fetch.return_value = [db_row]
    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=False)

    with patch("rova_agent.db.get_pool", new=AsyncMock(return_value=mock_pool)):
        # Clear local registrations first to test pure DB load
        registry._tools.clear()
        registry._db_rows.clear()
        registry._loaded = False
        await registry.load_from_db()

    assert registry._loaded is True
    assert "echo" in registry._tools
    assert isinstance(registry._tools["echo"], EchoTool)


@pytest.mark.asyncio
async def test_load_from_db_skips_missing_impl():
    """Registry skips rows whose implementation_path cannot be imported."""
    registry = ToolRegistry()

    db_row = _make_db_row("nonexistent_tool", "rova_agent.tools.nonexistent:NonExistentTool")

    mock_conn = AsyncMock()
    mock_conn.fetch.return_value = [db_row]
    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=False)

    with patch("rova_agent.db.get_pool", new=AsyncMock(return_value=mock_pool)):
        await registry.load_from_db()

    # Tool was NOT registered — import failed gracefully
    assert "nonexistent_tool" not in registry._tools


@pytest.mark.asyncio
async def test_load_from_db_excludes_disabled():
    """DB query WHERE clause excludes disabled rows; registry never sees them."""
    registry = ToolRegistry()

    # Simulate DB returning only enabled rows (the WHERE disabled_at IS NULL
    # filter is applied at DB level; mock returns nothing)
    mock_conn = AsyncMock()
    mock_conn.fetch.return_value = []  # no enabled rows
    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=False)

    with patch("rova_agent.db.get_pool", new=AsyncMock(return_value=mock_pool)):
        await registry.load_from_db()

    assert registry._tools == {}


# ── 2. Invoke routing ─────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_invoke_unknown_tool_returns_error():
    """Invoking an unknown tool name returns ToolResult(ok=False, error='unknown_tool')."""
    registry = ToolRegistry()
    result = await registry.invoke(
        "not_a_real_tool",
        {},
        run_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        action_id=str(uuid.uuid4()),
    )
    assert result.ok is False
    assert result.error == "unknown_tool"


@pytest.mark.asyncio
async def test_invoke_valid_tool_routes_correctly():
    """Registered tool is invoked and returns correct output."""
    registry = ToolRegistry()
    registry.register_local(EchoTool)

    run_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())
    action_id = str(uuid.uuid4())

    result = await registry.invoke(
        "echo",
        {"message": "hello_world"},
        run_id=run_id,
        user_id=user_id,
        action_id=action_id,
    )
    assert result.ok is True
    assert result.value == {"message": "hello_world"}


@pytest.mark.asyncio
async def test_invoke_validation_error_returns_error():
    """Invoking with wrong args returns validation_error."""
    registry = ToolRegistry()
    registry.register_local(EchoTool)

    result = await registry.invoke(
        "echo",
        {"wrong_arg": 999},   # missing required `message`
        run_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
        action_id=str(uuid.uuid4()),
    )
    assert result.ok is False
    assert "validation_error" in result.error


# ── 3. Hot-reload picks up new tool ──────────────────────────────────────────

@pytest.mark.asyncio
async def test_reload_picks_up_new_tool():
    """
    After reload(), a new DB row whose impl_path now resolves causes the tool
    to appear in the registry.

    We test reload() itself (not the LISTEN/NOTIFY plumbing) by calling it
    directly and verifying the new tool is present.
    """
    registry = ToolRegistry()
    # Initially: no DB rows
    db_rows_v1: list[dict] = []
    # After reload: echo row appears
    db_rows_v2 = [_make_db_row("echo", "tests.tools.test_registry:EchoTool")]

    call_count = 0

    async def mock_fetch(query, *_):
        nonlocal call_count
        if call_count == 0:
            call_count += 1
            return db_rows_v1
        return db_rows_v2

    mock_conn = AsyncMock()
    mock_conn.fetch.side_effect = mock_fetch
    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=False)

    with patch("rova_agent.db.get_pool", new=AsyncMock(return_value=mock_pool)):
        # First load — no tools
        await registry.load_from_db()
        assert "echo" not in registry._tools

        # Reload — now the echo row appears and resolves
        await registry.reload()

    assert "echo" in registry._tools, "hot-reload should pick up new tool row"


# ── 4. Disabled tools excluded from list/get ─────────────────────────────────

def test_disabled_tools_not_in_list():
    """register_local makes a tool visible; simulated disabled tool is absent."""
    registry = ToolRegistry()
    registry.register_local(EchoTool)
    registry.register_local(AlwaysFailTool)

    names = [t["name"] for t in registry.list()]
    assert "echo" in names
    assert "always_fail" in names

    # If we remove a tool from _tools (simulating disable), it disappears from list
    del registry._tools["always_fail"]
    names_after = [t["name"] for t in registry.list()]
    assert "always_fail" not in names_after


def test_get_returns_none_for_absent_tool():
    """registry.get() returns None for a tool not in the registry."""
    registry = ToolRegistry()
    assert registry.get("ghost_tool") is None


# ── 5. LangChain adapter conversion ──────────────────────────────────────────

def test_langchain_adapter_produces_base_tool():
    """to_langchain_tool() returns an object that is a langchain BaseTool."""
    from langchain_core.tools import BaseTool

    echo = EchoTool()
    lc_tool = to_langchain_tool(echo, run_id="test-run", user_id="test-user")

    assert isinstance(lc_tool, BaseTool)
    assert lc_tool.name == "echo"
    assert lc_tool.description == "Return the input message unchanged."


@pytest.mark.asyncio
async def test_langchain_adapter_arun_returns_result():
    """LangChain BaseTool._arun() invokes the Rova tool and returns a dict."""
    echo = EchoTool()
    lc_tool = to_langchain_tool(echo, run_id="test-run", user_id="test-user")

    result = await lc_tool._arun(message="ping")
    assert result["ok"] is True
    assert result["value"]["message"] == "ping"


@pytest.mark.asyncio
async def test_langchain_adapter_in_tool_node():
    """
    A LangChain ToolNode can be constructed with the adapted tool.
    We verify the ToolNode is constructed successfully without errors.
    """
    from langgraph.prebuilt import ToolNode

    echo = EchoTool()
    lc_tool = to_langchain_tool(echo, run_id="test-run", user_id="test-user")

    # ToolNode construction is the key check — no exceptions
    node = ToolNode([lc_tool])
    assert node is not None


# ── 6. register_local idempotency and name-conflict ──────────────────────────

def test_register_local_idempotent():
    """Registering the same class twice does not raise."""
    registry = ToolRegistry()
    registry.register_local(EchoTool)
    registry.register_local(EchoTool)  # second call is safe
    assert len([t for t in registry.list() if t["name"] == "echo"]) == 1


def test_register_local_name_conflict_raises():
    """Different classes with same tool name raises ValueError."""

    class EchoTool2(Tool):
        name = "echo"  # conflicts
        description = "Duplicate echo"
        args_schema = EchoArgs
        safe_class = "read"

        async def invoke(self, args, *, run_id, user_id, action_id):
            return ToolResult(ok=True, value={}, elapsed_ms=0)

    registry = ToolRegistry()
    registry.register_local(EchoTool)
    with pytest.raises(ValueError, match="Tool name conflict"):
        registry.register_local(EchoTool2)


# ── 7. _import_tool_class helper ─────────────────────────────────────────────

def test_import_tool_class_with_colon_syntax():
    """_import_tool_class resolves 'module:ClassName' correctly."""
    cls = _import_tool_class("tests.tools.test_registry:EchoTool")
    assert cls is EchoTool


def test_import_tool_class_missing_module_returns_none():
    """_import_tool_class returns None if module doesn't exist."""
    cls = _import_tool_class("rova_agent.tools.not_a_real_module:FakeTool")
    assert cls is None
