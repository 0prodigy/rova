"""
rova_agent.tools.git.commit — GitCommitTool.

Stages files and creates a commit.

  - NEVER uses --no-verify (pre-commit hooks always run).
  - NEVER uses --amend (always a new commit).
  - Supports optional co-author trailer appended to the commit message.

Returns a dict::

    {
        "sha":           str,   # full SHA of the new commit
        "message":       str,   # commit message as used
        "files_changed": int,   # number of files in this commit
    }

On failure returns a dict::

    {"error": str}
"""

from __future__ import annotations

import time
from typing import List, Optional, Type

from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

from rova_agent.tools.git._common import detect_repo_root, run_git


class GitCommitArgs(BaseModel):
    """Arguments for GitCommitTool."""

    message: str = Field(
        ...,
        description="Commit message (subject line, optionally followed by blank line + body).",
    )
    paths: list[str] | None = Field(
        default=None,
        description=(
            "List of relative or absolute paths to stage. "
            "None = stage all tracked changes via `git add -A`."
        ),
    )
    repo_root: str | None = Field(
        default=None,
        description="Absolute path to the git repository root. Detected from cwd if None.",
    )
    coauthor: str | None = Field(
        default=None,
        description=(
            "Optional co-author in 'Name <email>' format. "
            "Appended as a 'Co-authored-by:' trailer to the commit message."
        ),
    )


class GitCommitTool(BaseTool):
    """Stage files and create a git commit in the sandboxed workspace."""

    name: str = "git_commit"
    description: str = (
        "Stage files (or all tracked changes) and commit them. "
        "Pre-commit hooks always run (no --no-verify). "
        "Never amends — always creates a new commit. "
        "Optionally appends a Co-authored-by trailer."
    )
    args_schema: Type[BaseModel] = GitCommitArgs

    # Registry metadata (kept for DB sidecar / routes/tools.py)
    category: str = "git"
    sandbox_required: bool = True

    def _run(self, *args, **kwargs):
        raise NotImplementedError("GitCommitTool is async-only; use ainvoke.")

    async def _arun(
        self,
        message: str,
        paths: list[str] | None = None,
        repo_root: str | None = None,
        coauthor: str | None = None,
        **kwargs,
    ) -> dict:
        t0 = time.monotonic()

        # 1. Validate message is non-empty
        if not message.strip():
            return {"error": "commit_message must not be empty"}

        # 2. Resolve repo root
        try:
            root = detect_repo_root(repo_root)
        except RuntimeError as exc:
            return {"error": f"repo_detection_failed: {exc}"}

        # 3. Stage files
        if paths:
            add_args = ["add", "--"] + paths
        else:
            add_args = ["add", "-A"]

        rc_add, _, stderr_add = await run_git(add_args, repo_root=root)
        if rc_add != 0:
            elapsed_ms = int((time.monotonic() - t0) * 1000)
            return {"error": f"git_add_failed (rc={rc_add}): {stderr_add.strip()}"}

        # 4. Build commit message (optionally with co-author trailer)
        commit_message = message.rstrip()
        if coauthor:
            # Trailer must be separated from body by blank line
            if "\n\n" in commit_message:
                commit_message += f"\nCo-authored-by: {coauthor}"
            else:
                commit_message += f"\n\nCo-authored-by: {coauthor}"

        # 5. Commit — NEVER --no-verify, NEVER --amend
        rc_commit, stdout_commit, stderr_commit = await run_git(
            ["commit", "-m", commit_message],
            repo_root=root,
        )
        elapsed_ms = int((time.monotonic() - t0) * 1000)

        if rc_commit != 0:
            return {"error": f"git_commit_failed (rc={rc_commit}): {stderr_commit.strip()}"}

        # 6. Read new HEAD SHA
        rc_sha, sha_out, _ = await run_git(["rev-parse", "HEAD"], repo_root=root)
        sha = sha_out.strip() if rc_sha == 0 else "unknown"

        # 7. Count files changed in this commit
        rc_diff, diff_out, _ = await run_git(
            ["diff-tree", "--no-commit-id", "-r", "--name-only", sha],
            repo_root=root,
        )
        files_changed = len([f for f in diff_out.splitlines() if f.strip()]) if rc_diff == 0 else 0

        return {
            "sha": sha,
            "message": commit_message,
            "files_changed": files_changed,
        }
