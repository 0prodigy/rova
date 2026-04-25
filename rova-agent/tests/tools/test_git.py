"""
tests/tools/test_git.py — T-P1v3-B6 E2E test suite for git tools.

Test strategy:
  - git_branch / git_commit / git_push: real git operations against tmp repos.
    A bare repo in a second tmpdir acts as a mock origin (no network needed).
  - gh_pr_create / gh_pr_status: subprocess.run monkey-patched to capture
    exact CLI args and return controlled JSON; no live GitHub calls.
  - branch_name validation: parametrized bad-name table.
  - main-branch push refusal: asserted before subprocess is touched.

Pytest markers used: asyncio (pytest-asyncio), tmp_path (built-in).
"""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
import uuid
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from rova_agent.tools.git._common import validate_branch_name, PROTECTED_BRANCHES
from rova_agent.tools.git.branch import GitBranchTool, GitBranchArgs
from rova_agent.tools.git.commit import GitCommitTool, GitCommitArgs
from rova_agent.tools.git.push import GitPushTool, GitPushArgs
from rova_agent.tools.git.pr_create import GhPrCreateTool, GhPrCreateArgs
from rova_agent.tools.git.pr_status import GhPrStatusTool, GhPrStatusArgs


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

_RUN_ID = str(uuid.uuid4())
_USER_ID = str(uuid.uuid4())
_ACTION_ID = str(uuid.uuid4())

# Git config used in every fixture repo to avoid host-environment bleed.
_GIT_CONFIG = {
    "user.email": "ci-test@rova.dev",
    "user.name": "Rova CI",
    "commit.gpgsign": "false",
    "core.autocrlf": "false",
}


def _git(args: list[str], cwd: Path, **kwargs: Any) -> subprocess.CompletedProcess:
    """Run git synchronously inside a test fixture repo."""
    return subprocess.run(
        ["git", *args],
        cwd=str(cwd),
        capture_output=True,
        text=True,
        check=True,
        **kwargs,
    )


def make_git_repo(base: Path) -> Path:
    """
    Create a minimal git repo at base/repo/ with one initial commit.
    Returns the repo root path.
    """
    repo = base / "repo"
    repo.mkdir()
    _git(["init"], cwd=repo)
    # Configure identity — avoids host git config bleed
    for key, val in _GIT_CONFIG.items():
        _git(["config", key, val], cwd=repo)
    # Create initial commit so HEAD is valid
    (repo / "README.md").write_text("# test repo\n")
    _git(["add", "README.md"], cwd=repo)
    _git(["commit", "-m", "init: initial commit"], cwd=repo)
    return repo


def make_bare_repo(base: Path) -> Path:
    """Create a bare git repo at base/bare.git/ to serve as a mock origin."""
    bare = base / "bare.git"
    bare.mkdir()
    _git(["init", "--bare"], cwd=bare)
    return bare


# ---------------------------------------------------------------------------
# 1. Branch name validation
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "name,should_fail",
    [
        # Valid names
        ("feat/my-branch", False),
        ("fix-something", False),
        ("release/v1.0.0", False),
        ("chore_lint", False),
        # Invalid: empty
        ("", True),
        # Invalid: leading dash
        ("-bad", True),
        # Invalid: contains '..'
        ("feat/../oops", True),
        # Invalid: spaces
        ("branch with spaces", True),
        # Invalid: protected name 'main'
        ("main", True),
        # Invalid: protected name 'master'
        ("master", True),
        # Invalid: contains '~'
        ("feat~1", True),
        # Invalid: contains '^'
        ("feat^fix", True),
        # Invalid: contains ':'
        ("feat:fix", True),
        # Invalid: contains '*'
        ("feat*", True),
        # Invalid: contains '?'
        ("feat?", True),
        # Invalid: ends with .lock (via forbidden substring)
        ("repo.lock", True),
    ],
)
def test_validate_branch_name(name: str, should_fail: bool) -> None:
    err = validate_branch_name(name)
    if should_fail:
        assert err is not None, f"Expected validation error for '{name}'"
    else:
        assert err is None, f"Unexpected validation error for '{name}': {err}"


# ---------------------------------------------------------------------------
# 2. git_branch happy path
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_git_branch_creates_branch(tmp_path: Path) -> None:
    repo = make_git_repo(tmp_path)
    tool = GitBranchTool()
    args = GitBranchArgs(
        branch_name="feat/test-branch",
        from_ref="main",
        repo_root=str(repo),
    )
    result = await tool.invoke(args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID)

    assert result.ok, f"git_branch failed: {result.error}"
    assert result.value is not None
    assert result.value["branch"] == "feat/test-branch"
    assert len(result.value["ref"]) == 40  # full SHA

    # Verify git agrees
    out = _git(["rev-parse", "--abbrev-ref", "HEAD"], cwd=repo)
    assert out.stdout.strip() == "feat/test-branch"


@pytest.mark.asyncio
async def test_git_branch_rejects_invalid_name(tmp_path: Path) -> None:
    repo = make_git_repo(tmp_path)
    tool = GitBranchTool()
    args = GitBranchArgs(
        branch_name="bad..name",
        from_ref="main",
        repo_root=str(repo),
    )
    result = await tool.invoke(args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID)
    assert not result.ok
    assert "invalid_branch_name" in result.error


@pytest.mark.asyncio
async def test_git_branch_rejects_main(tmp_path: Path) -> None:
    repo = make_git_repo(tmp_path)
    tool = GitBranchTool()
    args = GitBranchArgs(
        branch_name="main",
        from_ref="main",
        repo_root=str(repo),
    )
    result = await tool.invoke(args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID)
    assert not result.ok
    assert "protected" in result.error.lower() or "invalid_branch_name" in result.error


# ---------------------------------------------------------------------------
# 3. git_commit happy path
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_git_commit_creates_commit(tmp_path: Path) -> None:
    repo = make_git_repo(tmp_path)
    # Write a new file
    (repo / "hello.txt").write_text("hello world\n")

    tool = GitCommitTool()
    args = GitCommitArgs(
        message="feat: add hello.txt",
        paths=["hello.txt"],
        repo_root=str(repo),
    )
    result = await tool.invoke(args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID)

    assert result.ok, f"git_commit failed: {result.error}"
    assert result.value is not None
    assert len(result.value["sha"]) == 40
    assert result.value["files_changed"] >= 1
    assert "feat: add hello.txt" in result.value["message"]

    # Verify HEAD advanced
    sha_out = _git(["rev-parse", "HEAD"], cwd=repo).stdout.strip()
    assert sha_out == result.value["sha"]


@pytest.mark.asyncio
async def test_git_commit_with_coauthor(tmp_path: Path) -> None:
    repo = make_git_repo(tmp_path)
    (repo / "coauth.txt").write_text("co-authored\n")

    tool = GitCommitTool()
    args = GitCommitArgs(
        message="chore: co-authored commit",
        paths=["coauth.txt"],
        repo_root=str(repo),
        coauthor="Bot Claude <noreply@anthropic.com>",
    )
    result = await tool.invoke(args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID)

    assert result.ok, f"git_commit with coauthor failed: {result.error}"
    # Verify Co-authored-by trailer is in the commit message
    log_out = _git(["log", "-1", "--format=%B"], cwd=repo).stdout
    assert "Co-authored-by: Bot Claude <noreply@anthropic.com>" in log_out


@pytest.mark.asyncio
async def test_git_commit_stage_all(tmp_path: Path) -> None:
    """paths=None should stage all tracked changes."""
    repo = make_git_repo(tmp_path)
    # Modify the existing README
    (repo / "README.md").write_text("# updated\n")

    tool = GitCommitTool()
    args = GitCommitArgs(
        message="docs: update README",
        paths=None,  # stage all
        repo_root=str(repo),
    )
    result = await tool.invoke(args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID)
    assert result.ok, f"git_commit (stage all) failed: {result.error}"
    assert result.value["files_changed"] >= 1


@pytest.mark.asyncio
async def test_git_commit_empty_message_fails(tmp_path: Path) -> None:
    repo = make_git_repo(tmp_path)
    tool = GitCommitTool()
    args = GitCommitArgs(message="   ", repo_root=str(repo))
    result = await tool.invoke(args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID)
    assert not result.ok
    assert "empty" in result.error.lower()


# ---------------------------------------------------------------------------
# 4. git_push — main-branch refusal (before touching subprocess)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_git_push_refuses_main() -> None:
    """main-branch push is refused without running any subprocess."""
    tool = GitPushTool()
    for protected in ("main", "master"):
        args = GitPushArgs(branch=protected)
        result = await tool.invoke(args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID)
        assert not result.ok
        assert "protected_branch_push_refused" in result.error


@pytest.mark.asyncio
async def test_git_push_to_bare_origin(tmp_path: Path) -> None:
    """Push to a real bare repo acting as origin — no network required."""
    repo = make_git_repo(tmp_path)
    bare = make_bare_repo(tmp_path)

    # Wire origin
    _git(["remote", "add", "origin", str(bare)], cwd=repo)
    # Create a feature branch with a commit to push
    _git(["checkout", "-b", "feat/push-test"], cwd=repo)
    (repo / "push.txt").write_text("push test\n")
    _git(["add", "push.txt"], cwd=repo)
    _git(["commit", "-m", "feat: push test file"], cwd=repo)

    tool = GitPushTool()
    args = GitPushArgs(
        branch="feat/push-test",
        remote="origin",
        set_upstream=True,
        repo_root=str(repo),
    )
    result = await tool.invoke(args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID)

    assert result.ok, f"git_push failed: {result.error}"
    assert result.value is not None
    assert result.value["branch"] == "feat/push-test"
    assert result.value["remote"] == "origin"
    assert len(result.value["hash"]) == 40

    # Verify branch exists in bare repo
    out = _git(["branch", "--list"], cwd=bare)
    assert "feat/push-test" in out.stdout


# ---------------------------------------------------------------------------
# 5. gh_pr_create — subprocess monkey-patch to assert CLI args
# ---------------------------------------------------------------------------


def _make_gh_mock(returncode: int = 0, stdout: str = "", stderr: str = "") -> AsyncMock:
    """Return an async mock for run_gh that captures args."""
    mock = AsyncMock(return_value=(returncode, stdout, stderr))
    return mock


@pytest.mark.asyncio
async def test_gh_pr_create_builds_correct_args(tmp_path: Path) -> None:
    """Assert gh CLI is called with the right flags."""
    repo = make_git_repo(tmp_path)
    # Set up a feature branch so 'current branch' detection works
    _git(["checkout", "-b", "feat/pr-test"], cwd=repo)

    pr_url = "https://github.com/org/repo/pull/42"

    captured_args: list[list[str]] = []

    async def mock_run_gh(args, *, cwd, timeout=60.0):
        captured_args.append(args)
        if args[0:2] == ["auth", "status"]:
            return (0, "", "")
        return (0, pr_url, "")

    with patch.dict(os.environ, {}, clear=False):
        # Ensure GITHUB_TOKEN is set so auth check short-circuits cleanly
        os.environ["GITHUB_TOKEN"] = "test-token"
        with patch("rova_agent.tools.git.pr_create.run_gh", side_effect=mock_run_gh):
            tool = GhPrCreateTool()
            args = GhPrCreateArgs(
                title="feat: my PR",
                body="Some description",
                base="main",
                head="feat/pr-test",
                draft=True,
                labels=["enhancement", "auto"],
                repo_root=str(repo),
            )
            result = await tool.invoke(
                args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID
            )

    assert result.ok, f"gh_pr_create failed: {result.error}"
    assert result.value["pr_number"] == 42
    assert result.value["pr_url"] == pr_url
    assert result.value["branch"] == "feat/pr-test"

    # Find the pr create invocation (not the auth check)
    pr_call = next(a for a in captured_args if a[0:2] == ["pr", "create"])
    assert "--title" in pr_call
    assert "feat: my PR" in pr_call
    assert "--body" in pr_call
    assert "Some description" in pr_call
    assert "--base" in pr_call
    assert "main" in pr_call
    assert "--head" in pr_call
    assert "feat/pr-test" in pr_call
    assert "--draft" in pr_call
    assert pr_call.count("--label") == 2


@pytest.mark.asyncio
async def test_gh_pr_create_no_auth_returns_error(tmp_path: Path) -> None:
    """If no GITHUB_TOKEN and gh auth status fails, return clear error."""
    repo = make_git_repo(tmp_path)

    async def mock_run_gh(args, *, cwd, timeout=60.0):
        return (1, "", "not logged in")

    env_without_token = {k: v for k, v in os.environ.items() if k != "GITHUB_TOKEN"}
    with patch.dict(os.environ, env_without_token, clear=True):
        with patch("rova_agent.tools.git.pr_create.run_gh", side_effect=mock_run_gh):
            tool = GhPrCreateTool()
            args = GhPrCreateArgs(
                title="test",
                body="test",
                repo_root=str(repo),
            )
            result = await tool.invoke(
                args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID
            )

    assert not result.ok
    assert "gh_auth_required" in result.error


@pytest.mark.asyncio
async def test_gh_pr_create_default_head_from_current_branch(tmp_path: Path) -> None:
    """When head=None, the tool detects the current branch."""
    repo = make_git_repo(tmp_path)
    _git(["checkout", "-b", "feat/auto-detect-head"], cwd=repo)

    pr_url = "https://github.com/org/repo/pull/99"

    captured_head: list[str] = []

    async def mock_run_gh(args, *, cwd, timeout=60.0):
        if "create" in args:
            idx = args.index("--head")
            captured_head.append(args[idx + 1])
        return (0, pr_url, "")

    with patch.dict(os.environ, {"GITHUB_TOKEN": "tok"}):
        with patch("rova_agent.tools.git.pr_create.run_gh", side_effect=mock_run_gh):
            tool = GhPrCreateTool()
            args = GhPrCreateArgs(
                title="test",
                body="body",
                head=None,  # should auto-detect
                repo_root=str(repo),
            )
            result = await tool.invoke(
                args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID
            )

    assert result.ok, f"pr_create with auto-detect head failed: {result.error}"
    assert captured_head == ["feat/auto-detect-head"]


# ---------------------------------------------------------------------------
# 6. gh_pr_status — subprocess monkey-patch
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_gh_pr_status_by_number(tmp_path: Path) -> None:
    """gh pr status with pr_number builds correct args and parses JSON."""
    repo = make_git_repo(tmp_path)

    sample_response = {
        "number": 42,
        "state": "OPEN",
        "mergeable": "MERGEABLE",
        "title": "feat: test PR",
        "url": "https://github.com/org/repo/pull/42",
        "headRefName": "feat/test",
        "baseRefName": "main",
        "reviews": [],
        "statusCheckRollup": [{"name": "ci", "state": "SUCCESS"}],
    }

    captured_args: list[list[str]] = []

    async def mock_run_gh(args, *, cwd, timeout=30.0):
        captured_args.append(args)
        if args[0:2] == ["auth", "status"]:
            return (0, "", "")
        return (0, json.dumps(sample_response), "")

    with patch.dict(os.environ, {"GITHUB_TOKEN": "tok"}):
        with patch("rova_agent.tools.git.pr_status.run_gh", side_effect=mock_run_gh):
            tool = GhPrStatusTool()
            args = GhPrStatusArgs(pr_number=42, repo_root=str(repo))
            result = await tool.invoke(
                args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID
            )

    assert result.ok, f"gh_pr_status failed: {result.error}"
    val = result.value
    assert val["number"] == 42
    assert val["state"] == "OPEN"
    assert val["mergeable"] == "MERGEABLE"
    assert val["title"] == "feat: test PR"
    assert val["head_ref"] == "feat/test"
    assert val["base_ref"] == "main"
    assert val["checks"] == [{"name": "ci", "state": "SUCCESS"}]

    # Check CLI args contain the pr number
    pr_call = next(a for a in captured_args if a[0:2] == ["pr", "view"])
    assert "42" in pr_call
    assert "--json" in pr_call


@pytest.mark.asyncio
async def test_gh_pr_status_by_branch(tmp_path: Path) -> None:
    """gh pr status with branch uses --branch flag."""
    repo = make_git_repo(tmp_path)

    sample_response = {
        "number": 7,
        "state": "OPEN",
        "mergeable": "UNKNOWN",
        "title": "test",
        "url": "https://github.com/org/repo/pull/7",
        "headRefName": "feat/branch-lookup",
        "baseRefName": "main",
        "reviews": [],
        "statusCheckRollup": [],
    }

    captured_args: list[list[str]] = []

    async def mock_run_gh(args, *, cwd, timeout=30.0):
        captured_args.append(args)
        return (0, json.dumps(sample_response), "")

    with patch.dict(os.environ, {"GITHUB_TOKEN": "tok"}):
        with patch("rova_agent.tools.git.pr_status.run_gh", side_effect=mock_run_gh):
            tool = GhPrStatusTool()
            args = GhPrStatusArgs(branch="feat/branch-lookup", repo_root=str(repo))
            result = await tool.invoke(
                args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID
            )

    assert result.ok
    pr_call = next(a for a in captured_args if a[0:2] == ["pr", "view"])
    assert "--branch" in pr_call
    assert "feat/branch-lookup" in pr_call


@pytest.mark.asyncio
async def test_gh_pr_status_no_auth_returns_error(tmp_path: Path) -> None:
    repo = make_git_repo(tmp_path)

    async def mock_run_gh(args, *, cwd, timeout=30.0):
        return (1, "", "not logged in")

    env_without_token = {k: v for k, v in os.environ.items() if k != "GITHUB_TOKEN"}
    with patch.dict(os.environ, env_without_token, clear=True):
        with patch("rova_agent.tools.git.pr_status.run_gh", side_effect=mock_run_gh):
            tool = GhPrStatusTool()
            args = GhPrStatusArgs(repo_root=str(repo))
            result = await tool.invoke(
                args, run_id=_RUN_ID, user_id=_USER_ID, action_id=_ACTION_ID
            )

    assert not result.ok
    assert "gh_auth_required" in result.error


# ---------------------------------------------------------------------------
# 7. Tool metadata contract
# ---------------------------------------------------------------------------


def test_tool_metadata_contracts() -> None:
    """All 5 B6 tools satisfy the ToolBase ClassVar contract."""
    from rova_agent.tools.registry.base import ToolBase

    tools = [
        GitBranchTool,
        GitCommitTool,
        GitPushTool,
        GhPrCreateTool,
        GhPrStatusTool,
    ]

    for cls in tools:
        assert issubclass(cls, ToolBase), f"{cls.__name__} must subclass ToolBase"
        assert cls.name, f"{cls.__name__}.name must be non-empty"
        assert cls.description, f"{cls.__name__}.description must be non-empty"
        assert cls.args_schema is not None, f"{cls.__name__}.args_schema must be set"
        assert cls.category == "git", f"{cls.__name__}.category must be 'git'"
        assert cls.sandbox_required is True, f"{cls.__name__}.sandbox_required must be True"

    # PR tools require auth
    for cls in (GhPrCreateTool, GhPrStatusTool):
        assert "GITHUB_TOKEN" in cls.auth_keys, (
            f"{cls.__name__}.auth_keys must include 'GITHUB_TOKEN'"
        )
