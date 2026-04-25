"""
rova_agent.tools.git.commit — GitCommitTool.

Stages files and creates a commit.

  - NEVER uses --no-verify (pre-commit hooks always run).
  - NEVER uses --amend (always a new commit).
  - Supports optional co-author trailer appended to the commit message.

ToolResult value shape::

    {
        "sha":           str,   # full SHA of the new commit
        "message":       str,   # commit message as used
        "files_changed": int,   # number of files in this commit
    }
"""

from __future__ import annotations

import time
from typing import ClassVar

from pydantic import BaseModel, Field

from rova_agent.tools.registry.base import ToolBase, ToolResult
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


class GitCommitTool(ToolBase):
    """Stage files and create a git commit in the sandboxed workspace."""

    name: ClassVar[str] = "git_commit"
    description: ClassVar[str] = (
        "Stage files (or all tracked changes) and commit them. "
        "Pre-commit hooks always run (no --no-verify). "
        "Never amends — always creates a new commit. "
        "Optionally appends a Co-authored-by trailer."
    )
    args_schema: ClassVar[type[BaseModel]] = GitCommitArgs
    requires_capability: ClassVar[list[str]] = []
    safe_class: ClassVar[str] = "side_effect"
    version: ClassVar[str] = "1.0.0"
    category: ClassVar[str] = "git"
    sandbox_required: ClassVar[bool] = True
    auth_keys: ClassVar[list[str]] = []

    async def invoke(
        self,
        args: GitCommitArgs,  # type: ignore[override]
        *,
        run_id: str,
        user_id: str,
        action_id: str,
    ) -> ToolResult:
        t0 = time.monotonic()

        # 1. Validate message is non-empty
        if not args.message.strip():
            return ToolResult(ok=False, error="commit_message must not be empty", elapsed_ms=0)

        # 2. Resolve repo root
        try:
            root = detect_repo_root(args.repo_root)
        except RuntimeError as exc:
            return ToolResult(ok=False, error=f"repo_detection_failed: {exc}", elapsed_ms=0)

        # 3. Stage files
        if args.paths:
            add_args = ["add", "--"] + args.paths
        else:
            add_args = ["add", "-A"]

        rc_add, _, stderr_add = await run_git(add_args, repo_root=root)
        if rc_add != 0:
            elapsed_ms = int((time.monotonic() - t0) * 1000)
            return ToolResult(
                ok=False,
                error=f"git_add_failed (rc={rc_add}): {stderr_add.strip()}",
                elapsed_ms=elapsed_ms,
            )

        # 4. Build commit message (optionally with co-author trailer)
        commit_message = args.message.rstrip()
        if args.coauthor:
            # Trailer must be separated from body by blank line
            if "\n\n" in commit_message:
                commit_message += f"\nCo-authored-by: {args.coauthor}"
            else:
                commit_message += f"\n\nCo-authored-by: {args.coauthor}"

        # 5. Commit — NEVER --no-verify, NEVER --amend
        rc_commit, stdout_commit, stderr_commit = await run_git(
            ["commit", "-m", commit_message],
            repo_root=root,
        )
        elapsed_ms = int((time.monotonic() - t0) * 1000)

        if rc_commit != 0:
            return ToolResult(
                ok=False,
                error=f"git_commit_failed (rc={rc_commit}): {stderr_commit.strip()}",
                elapsed_ms=elapsed_ms,
            )

        # 6. Read new HEAD SHA
        rc_sha, sha_out, _ = await run_git(["rev-parse", "HEAD"], repo_root=root)
        sha = sha_out.strip() if rc_sha == 0 else "unknown"

        # 7. Count files changed in this commit
        rc_diff, diff_out, _ = await run_git(
            ["diff-tree", "--no-commit-id", "-r", "--name-only", sha],
            repo_root=root,
        )
        files_changed = len([f for f in diff_out.splitlines() if f.strip()]) if rc_diff == 0 else 0

        return ToolResult(
            ok=True,
            value={
                "sha": sha,
                "message": commit_message,
                "files_changed": files_changed,
            },
            elapsed_ms=elapsed_ms,
        )
