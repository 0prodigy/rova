"""
rova_agent.tools.git.branch — GitBranchTool.

Creates a new git branch via:
    git fetch && git checkout -B <branch_name> <from_ref>

Branch name is validated (no spaces, no '..', no leading '-',
no protected names, no git-special chars).

Returns a dict::

    {
        "branch": str,   # the branch name created
        "ref":    str,   # the SHA HEAD now points to on that branch
    }

On failure returns a dict::

    {"error": str}
"""

from __future__ import annotations

import time
from typing import Type

from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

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


class GitBranchTool(BaseTool):
    """Create or reset a git branch (checkout -B) in the sandboxed workspace."""

    name: str = "git_branch"
    description: str = (
        "Create or reset a git branch in the sandboxed workspace. "
        "Runs: git fetch && git checkout -B <branch_name> <from_ref>. "
        "Validates branch_name; refuses 'main'/'master'."
    )
    args_schema: Type[BaseModel] = GitBranchArgs

    # Registry metadata (kept for DB sidecar / routes/tools.py)
    category: str = "git"
    sandbox_required: bool = True

    def _run(self, *args, **kwargs):
        raise NotImplementedError("GitBranchTool is async-only; use ainvoke.")

    async def _arun(
        self,
        branch_name: str,
        from_ref: str = "main",
        repo_root: str | None = None,
        **kwargs,
    ) -> dict:
        t0 = time.monotonic()

        # 1. Validate branch name
        err = validate_branch_name(branch_name)
        if err:
            return {"error": f"invalid_branch_name: {err}"}

        # 2. Resolve repo root
        try:
            root = detect_repo_root(repo_root)
        except RuntimeError as exc:
            return {"error": f"repo_detection_failed: {exc}"}

        # 3. Fetch to update remote tracking refs (best-effort; fail is non-fatal)
        await run_git(["fetch", "--quiet"], repo_root=root)

        # 4. Create / reset the branch
        rc, stdout, stderr = await run_git(
            ["checkout", "-B", branch_name, from_ref],
            repo_root=root,
        )
        elapsed_ms = int((time.monotonic() - t0) * 1000)

        if rc != 0:
            return {"error": f"git_checkout_failed (rc={rc}): {stderr.strip()}"}

        # 5. Read resulting HEAD SHA
        rc_sha, sha_out, sha_err = await run_git(
            ["rev-parse", "HEAD"],
            repo_root=root,
        )
        sha = sha_out.strip() if rc_sha == 0 else "unknown"

        return {"branch": branch_name, "ref": sha}
