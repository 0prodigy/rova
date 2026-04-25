"""
tests/tools/test_b2.py — B2 shell + file tools test suite.

Coverage:
  - sandbox.assert_in_sandbox rejects /etc/passwd (outside sandbox)
  - sandbox.assert_in_sandbox accepts a path inside sandbox
  - bash_exec happy path (echo hello)
  - bash_exec rejects cwd outside sandbox
  - bash_exec timeout is enforced
  - file_edit happy path + non-unique old_string error
  - FileManagementToolkit tools are loaded into TOOLS
  - All TOOLS entries are BaseTool instances
"""

from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path

import pytest
from langchain_core.tools import BaseTool


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture(autouse=True)
def sandbox_env(tmp_path, monkeypatch):
    """Point ROVA_SANDBOX_ROOT at a per-test tmp dir for isolation."""
    monkeypatch.setenv("ROVA_SANDBOX_ROOT", str(tmp_path))
    yield tmp_path


# ---------------------------------------------------------------------------
# sandbox helper
# ---------------------------------------------------------------------------


def test_assert_in_sandbox_rejects_etc_passwd(sandbox_env):
    """assert_in_sandbox must raise ValueError for /etc/passwd."""
    from rova_agent.tools.sandbox import assert_in_sandbox

    with pytest.raises(ValueError, match="outside the sandbox"):
        assert_in_sandbox("/etc/passwd")


def test_assert_in_sandbox_accepts_inside_path(sandbox_env):
    """assert_in_sandbox accepts a path that lives inside the sandbox root."""
    from rova_agent.tools.sandbox import assert_in_sandbox

    inside = sandbox_env / "subdir" / "file.txt"
    inside.parent.mkdir(parents=True, exist_ok=True)
    inside.touch()
    resolved = assert_in_sandbox(inside)
    assert resolved == inside.resolve()


def test_resolve_sandbox_root_creates_dir(sandbox_env, tmp_path, monkeypatch):
    """resolve_sandbox_root creates the directory if it does not exist."""
    from rova_agent.tools.sandbox import resolve_sandbox_root

    new_sandbox = tmp_path / "new_sandbox"
    monkeypatch.setenv("ROVA_SANDBOX_ROOT", str(new_sandbox))
    root = resolve_sandbox_root()
    assert root.exists()
    assert root.is_dir()


def test_per_run_dir_creates_subdir(sandbox_env):
    """per_run_dir creates <sandbox_root>/<run_id>/ and returns the path."""
    from rova_agent.tools.sandbox import per_run_dir

    d = per_run_dir("run-abc-123")
    assert d.exists()
    assert d.is_dir()
    assert d.name == "run-abc-123"


# ---------------------------------------------------------------------------
# BashExecTool
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_bash_exec_happy_path(sandbox_env):
    """bash_exec executes 'echo hello' and returns stdout."""
    from rova_agent.tools.shell.bash import BashExecTool

    tool = BashExecTool()
    raw = await tool.ainvoke({"command": "echo hello"})
    result = json.loads(raw)
    assert result["returncode"] == 0
    assert "hello" in result["stdout"]
    assert result["duration_sec"] >= 0


@pytest.mark.asyncio
async def test_bash_exec_rejects_cwd_outside_sandbox(sandbox_env):
    """bash_exec must refuse a cwd outside ROVA_SANDBOX_ROOT."""
    from rova_agent.tools.shell.bash import BashExecTool

    tool = BashExecTool()
    raw = await tool.ainvoke({"command": "echo hi", "cwd": "/etc"})
    result = json.loads(raw)
    assert "error" in result
    assert "sandbox" in result["error"].lower()


@pytest.mark.asyncio
async def test_bash_exec_timeout_enforced(sandbox_env):
    """bash_exec kills the process when timeout_sec is exceeded."""
    from rova_agent.tools.shell.bash import BashExecTool

    tool = BashExecTool()
    raw = await tool.ainvoke({"command": "sleep 10", "timeout_sec": 1})
    result = json.loads(raw)
    assert result["returncode"] == -1
    assert "timed out" in result["stderr"].lower() or result["returncode"] == -1


@pytest.mark.asyncio
async def test_bash_exec_cwd_inside_sandbox(sandbox_env):
    """bash_exec uses an explicit cwd inside the sandbox without error."""
    from rova_agent.tools.shell.bash import BashExecTool

    subdir = sandbox_env / "work"
    subdir.mkdir()
    tool = BashExecTool()
    raw = await tool.ainvoke({"command": "pwd", "cwd": str(subdir)})
    result = json.loads(raw)
    assert result["returncode"] == 0


# ---------------------------------------------------------------------------
# FileEditTool
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_file_edit_happy_path(sandbox_env):
    """FileEditTool replaces a unique string in a file."""
    from rova_agent.tools.files.edit import FileEditTool

    target = sandbox_env / "hello.txt"
    target.write_text("hello world")

    tool = FileEditTool()
    result = await tool.ainvoke(
        {"path": str(target), "old_string": "world", "new_string": "rova"}
    )
    assert "ok" in result
    assert target.read_text() == "hello rova"


@pytest.mark.asyncio
async def test_file_edit_non_unique_error(sandbox_env):
    """FileEditTool errors when old_string appears more than once and replace_all is False."""
    from rova_agent.tools.files.edit import FileEditTool

    target = sandbox_env / "dup.txt"
    target.write_text("foo bar foo")

    tool = FileEditTool()
    result = await tool.ainvoke(
        {"path": str(target), "old_string": "foo", "new_string": "baz"}
    )
    assert "error" in result
    assert "2" in result  # mentions the count


@pytest.mark.asyncio
async def test_file_edit_not_found_error(sandbox_env):
    """FileEditTool errors when old_string does not appear in file."""
    from rova_agent.tools.files.edit import FileEditTool

    target = sandbox_env / "empty.txt"
    target.write_text("something else")

    tool = FileEditTool()
    result = await tool.ainvoke(
        {"path": str(target), "old_string": "missing", "new_string": "x"}
    )
    assert "error" in result
    assert "not found" in result


@pytest.mark.asyncio
async def test_file_edit_replace_all(sandbox_env):
    """FileEditTool replaces every occurrence when replace_all=True."""
    from rova_agent.tools.files.edit import FileEditTool

    target = sandbox_env / "multi.txt"
    target.write_text("a b a b a")

    tool = FileEditTool()
    result = await tool.ainvoke(
        {
            "path": str(target),
            "old_string": "a",
            "new_string": "Z",
            "replace_all": True,
        }
    )
    assert "ok" in result
    assert target.read_text() == "Z b Z b Z"


@pytest.mark.asyncio
async def test_file_edit_rejects_path_outside_sandbox(sandbox_env):
    """FileEditTool errors when path is outside ROVA_SANDBOX_ROOT."""
    from rova_agent.tools.files.edit import FileEditTool

    tool = FileEditTool()
    result = await tool.ainvoke(
        {"path": "/etc/passwd", "old_string": "root", "new_string": "rova"}
    )
    assert "error" in result
    assert "sandbox" in result.lower()


# ---------------------------------------------------------------------------
# FileManagementToolkit tools loaded into TOOLS
# ---------------------------------------------------------------------------


def test_file_management_tools_in_tools_list():
    """TOOLS must contain the four FileManagementToolkit tools."""
    from rova_agent.tools import TOOLS

    tool_names = {t.name for t in TOOLS}
    expected = {"read_file", "write_file", "list_directory", "file_search"}
    missing = expected - tool_names
    assert not missing, f"Missing file-mgmt tools: {missing}"


def test_b2_tools_in_tools_list():
    """TOOLS must contain bash_exec and file_edit."""
    from rova_agent.tools import TOOLS

    tool_names = {t.name for t in TOOLS}
    assert "bash_exec" in tool_names
    assert "file_edit" in tool_names


def test_all_tools_are_base_tool_instances():
    """Every entry in TOOLS must be a BaseTool instance (regression guard)."""
    from rova_agent.tools import TOOLS

    for tool in TOOLS:
        assert isinstance(tool, BaseTool), (
            f"Expected BaseTool, got {type(tool).__name__}: {tool!r}"
        )


def test_tools_count_increased_by_at_least_6():
    """TOOLS list must contain at least 14 entries (8 pre-B2 + 6 B2)."""
    from rova_agent.tools import TOOLS

    assert len(TOOLS) >= 14, (
        f"Expected >= 14 tools, got {len(TOOLS)}: {[t.name for t in TOOLS]}"
    )


# ---------------------------------------------------------------------------
# FileManagementToolkit read_file rejects paths outside root_dir
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_toolkit_read_file_rejects_outside_path(sandbox_env):
    """The toolkit's read_file tool returns an error for /etc/passwd."""
    from langchain_community.agent_toolkits import FileManagementToolkit

    toolkit = FileManagementToolkit(
        root_dir=str(sandbox_env),
        selected_tools=["read_file"],
    )
    read_tool = toolkit.get_tools()[0]
    result = await read_tool.arun("/etc/passwd")
    assert "error" in result.lower() or "access denied" in result.lower() or "permission" in result.lower()
