"""
rova_agent.tools.git._common — Shared helpers for git tools.

Private module; do not import from outside rova_agent.tools.git.
"""

from __future__ import annotations

import asyncio
import os
import re
import subprocess
from pathlib import Path

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

# Branches that must never be pushed to (guards in git_push).
PROTECTED_BRANCHES: frozenset[str] = frozenset({"main", "master"})

# Regex for a valid git branch / ref component.
# Allows alphanumeric, -, _, /, . — rejects anything git dislikes.
# We also run explicit substring checks for '..' and leading '-'.
_BRANCH_NAME_RE = re.compile(r"^[A-Za-z0-9._/\-]+$")

# Patterns that are never valid in a branch name regardless of regex.
_BRANCH_FORBIDDEN_SUBSTRINGS: tuple[str, ...] = (
    "..",        # git ambiguous
    ".lock",     # lock-file suffix
    "@{",        # reflog shorthand
    "\\",        # no backslashes in refs
)

_BRANCH_FORBIDDEN_CHARS = set("~^:?*[\\")  # shell-glob / git special chars


def validate_branch_name(name: str) -> str | None:
    """
    Validate a git branch name.

    Returns None on valid, or a human-readable error string on invalid.
    Rules (union of git check-ref-format rules + brief spec):
      - Not empty
      - No spaces
      - No leading '-'
      - No '..' substring
      - No '.lock' suffix
      - No special git/shell chars: ~ ^ : ? * [ \\
      - No control characters
      - Not 'main' or 'master' (would clobber the protected branch)
    """
    if not name:
        return "branch_name must not be empty"
    if name[0] == "-":
        return "branch_name must not start with '-'"
    if " " in name:
        return "branch_name must not contain spaces"
    if name in PROTECTED_BRANCHES:
        return f"branch_name '{name}' is a protected branch; refusing to create"
    for sub in _BRANCH_FORBIDDEN_SUBSTRINGS:
        if sub in name:
            return f"branch_name must not contain '{sub}'"
    if any(c in _BRANCH_FORBIDDEN_CHARS for c in name):
        return "branch_name contains forbidden characters (~ ^ : ? * [ \\)"
    if any(ord(c) < 32 for c in name):
        return "branch_name must not contain control characters"
    if not _BRANCH_NAME_RE.match(name):
        return (
            "branch_name contains invalid characters; "
            "allowed: [A-Za-z0-9._/-]"
        )
    return None


def detect_repo_root(cwd: str | None) -> Path:
    """
    Detect the git repository root from `cwd` (or current process cwd if None).

    Returns the absolute path to the repo root.
    Raises RuntimeError if `cwd` is not inside a git repository.
    """
    start = Path(cwd).resolve() if cwd else Path.cwd()
    try:
        result = subprocess.run(
            ["git", "rev-parse", "--show-toplevel"],
            cwd=str(start),
            capture_output=True,
            text=True,
            check=True,
        )
        return Path(result.stdout.strip())
    except subprocess.CalledProcessError as exc:
        raise RuntimeError(
            f"not a git repository (or any parent up to mount point): {start}\n"
            f"stderr: {exc.stderr.strip()}"
        ) from exc


async def run_git(
    args: list[str],
    *,
    repo_root: Path,
    extra_env: dict[str, str] | None = None,
    timeout: float = 60.0,
) -> tuple[int, str, str]:
    """
    Run a git command in `repo_root` asynchronously.

    Returns (returncode, stdout, stderr).
    Never raises on non-zero exit — callers must check returncode.
    """
    env = dict(os.environ)
    if extra_env:
        env.update(extra_env)

    proc = await asyncio.create_subprocess_exec(
        "git",
        *args,
        cwd=str(repo_root),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env=env,
    )
    try:
        stdout_bytes, stderr_bytes = await asyncio.wait_for(
            proc.communicate(), timeout=timeout
        )
    except asyncio.TimeoutError:
        proc.kill()
        await proc.communicate()
        return -1, "", f"git command timed out after {timeout}s"

    rc = proc.returncode if proc.returncode is not None else -1
    return rc, stdout_bytes.decode("utf-8", errors="replace"), stderr_bytes.decode("utf-8", errors="replace")


async def run_gh(
    args: list[str],
    *,
    cwd: Path,
    timeout: float = 60.0,
) -> tuple[int, str, str]:
    """
    Run a `gh` CLI command in `cwd` asynchronously.

    Returns (returncode, stdout, stderr).
    """
    proc = await asyncio.create_subprocess_exec(
        "gh",
        *args,
        cwd=str(cwd),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        stdout_bytes, stderr_bytes = await asyncio.wait_for(
            proc.communicate(), timeout=timeout
        )
    except asyncio.TimeoutError:
        proc.kill()
        await proc.communicate()
        return -1, "", f"gh command timed out after {timeout}s"

    rc = proc.returncode if proc.returncode is not None else -1
    return rc, stdout_bytes.decode("utf-8", errors="replace"), stderr_bytes.decode("utf-8", errors="replace")
