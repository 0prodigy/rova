"""
rova_agent.tools.git.branch — GitBranchTool.

Creates a new git branch via:
    git fetch && git checkout -B <branch_name> <from_ref>

Branch name is validated (no spaces, no '..', no leading '-',
no protected names, no git-special chars).

ToolResult value shape::

    {
        "branch": str,   # the branch name created
        "ref":    str,   # the SHA HEAD now points to on that branch
    }
"""

from __future__ import annotations

import time
from typing import ClassVar

from pydantic import BaseModel, Field

from rova_agent.tools.registry.base import ToolBase, ToolResult
from rova_agent.tools.git._common import (
    detect_repo_root,
    run_git,
    validate_branch_name,
)


class GitBranchArgs(BaseModel):
    """Arguments for GitBranchTool."""

    branch_name: str = Field(
        ...,
        description=(
            "Name for the new branch. Must satisfy git ref-name rules: "
            "no spaces, no '..', no leading '-', not 'main' or 'master'."
        ),
    )
    from_ref: str = Field(
        default="main",
        description="The ref (branch, tag, SHA) to branch from.",
    )
    repo_root: str | None = Field(
        default=None,
        description="Absolute path to the git repository root. Detected from cwd if None.",
    )


class GitBranchTool(ToolBase):
    """Create a new git branch (checkout -B) in the sandboxed workspace."""

    name: ClassVar[str] = "git_branch"
    description: ClassVar[str] = (
        "Create or reset a git branch in the sandboxed workspace. "
        "Runs: git fetch && git checkout -B <branch_name> <from_ref>. "
        "Validates branch_name; refuses 'main'/'master'."
    )
    args_schema: ClassVar[type[BaseModel]] = GitBranchArgs
    requires_capability: ClassVar[list[str]] = []
    safe_class: ClassVar[str] = "side_effect"
    version: ClassVar[str] = "1.0.0"
    category: ClassVar[str] = "git"
    sandbox_required: ClassVar[bool] = True
    auth_keys: ClassVar[list[str]] = []

    async def invoke(
        self,
        args: GitBranchArgs,  # type: ignore[override]
        *,
        run_id: str,
        user_id: str,
        action_id: str,
    ) -> ToolResult:
        t0 = time.monotonic()

        # 1. Validate branch name
        err = validate_branch_name(args.branch_name)
        if err:
            return ToolResult(ok=False, error=f"invalid_branch_name: {err}", elapsed_ms=0)

        # 2. Resolve repo root
        try:
            root = detect_repo_root(args.repo_root)
        except RuntimeError as exc:
            return ToolResult(ok=False, error=f"repo_detection_failed: {exc}", elapsed_ms=0)

        # 3. Fetch to update remote tracking refs (best-effort; fail is non-fatal)
        rc_fetch, _, stderr_fetch = await run_git(["fetch", "--quiet"], repo_root=root)
        # We do not abort on fetch failure — the repo may have no remote configured.
        # Non-zero fetch is only a warning in sandbox usage.

        # 4. Create / reset the branch
        rc, stdout, stderr = await run_git(
            ["checkout", "-B", args.branch_name, args.from_ref],
            repo_root=root,
        )
        elapsed_ms = int((time.monotonic() - t0) * 1000)

        if rc != 0:
            return ToolResult(
                ok=False,
                error=f"git_checkout_failed (rc={rc}): {stderr.strip()}",
                elapsed_ms=elapsed_ms,
            )

        # 5. Read resulting HEAD SHA
        rc_sha, sha_out, sha_err = await run_git(
            ["rev-parse", "HEAD"],
            repo_root=root,
        )
        sha = sha_out.strip() if rc_sha == 0 else "unknown"

        return ToolResult(
            ok=True,
            value={"branch": args.branch_name, "ref": sha},
            elapsed_ms=elapsed_ms,
        )
