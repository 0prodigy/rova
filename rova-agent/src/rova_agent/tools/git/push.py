"""
rova_agent.tools.git.push — GitPushTool.

Pushes a branch to a remote.

  - NEVER pushes to 'main' or 'master' (hard guard, returns error immediately).
  - NEVER uses --force or --force-with-lease.
  - Uses -u flag when set_upstream=True (the default).

ToolResult value shape::

    {
        "remote": str,   # e.g. "origin"
        "branch": str,   # branch pushed
        "hash":   str,   # HEAD SHA after the push
    }
"""

from __future__ import annotations

import time
from typing import ClassVar

from pydantic import BaseModel, Field

from rova_agent.tools.registry.base import ToolBase, ToolResult
from rova_agent.tools.git._common import (
    PROTECTED_BRANCHES,
    detect_repo_root,
    run_git,
)


class GitPushArgs(BaseModel):
    """Arguments for GitPushTool."""

    branch: str = Field(
        ...,
        description=(
            "Local branch name to push. Must not be 'main' or 'master'."
        ),
    )
    remote: str = Field(
        default="origin",
        description="Remote name to push to.",
    )
    set_upstream: bool = Field(
        default=True,
        description="If True, pass -u to set remote tracking branch.",
    )
    repo_root: str | None = Field(
        default=None,
        description="Absolute path to the git repository root. Detected from cwd if None.",
    )


class GitPushTool(ToolBase):
    """Push a branch to a remote git repository."""

    name: ClassVar[str] = "git_push"
    description: ClassVar[str] = (
        "Push a branch to a remote. "
        "Refuses to push to 'main' or 'master'. "
        "Never uses --force or --force-with-lease. "
        "Defaults to -u (set upstream tracking branch)."
    )
    args_schema: ClassVar[type[BaseModel]] = GitPushArgs
    requires_capability: ClassVar[list[str]] = []
    safe_class: ClassVar[str] = "side_effect"
    version: ClassVar[str] = "1.0.0"
    category: ClassVar[str] = "git"
    sandbox_required: ClassVar[bool] = True
    auth_keys: ClassVar[list[str]] = []

    async def invoke(
        self,
        args: GitPushArgs,  # type: ignore[override]
        *,
        run_id: str,
        user_id: str,
        action_id: str,
    ) -> ToolResult:
        t0 = time.monotonic()

        # 1. Hard guard — never push to protected branches
        if args.branch in PROTECTED_BRANCHES:
            return ToolResult(
                ok=False,
                error=(
                    f"protected_branch_push_refused: "
                    f"pushing to '{args.branch}' is forbidden. "
                    "Use a feature branch."
                ),
                elapsed_ms=0,
            )

        # 2. Resolve repo root
        try:
            root = detect_repo_root(args.repo_root)
        except RuntimeError as exc:
            return ToolResult(ok=False, error=f"repo_detection_failed: {exc}", elapsed_ms=0)

        # 3. Build push command (no --force, no --force-with-lease)
        push_args = ["push"]
        if args.set_upstream:
            push_args.append("-u")
        push_args += [args.remote, args.branch]

        rc, stdout, stderr = await run_git(push_args, repo_root=root, timeout=120.0)
        elapsed_ms = int((time.monotonic() - t0) * 1000)

        if rc != 0:
            return ToolResult(
                ok=False,
                error=f"git_push_failed (rc={rc}): {stderr.strip()}",
                elapsed_ms=elapsed_ms,
            )

        # 4. Read HEAD SHA for the pushed commit
        rc_sha, sha_out, _ = await run_git(["rev-parse", "HEAD"], repo_root=root)
        sha = sha_out.strip() if rc_sha == 0 else "unknown"

        return ToolResult(
            ok=True,
            value={
                "remote": args.remote,
                "branch": args.branch,
                "hash": sha,
            },
            elapsed_ms=elapsed_ms,
        )
