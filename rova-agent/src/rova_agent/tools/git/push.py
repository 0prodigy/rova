"""
rova_agent.tools.git.push — GitPushTool.

Pushes a branch to a remote.

  - NEVER pushes to 'main' or 'master' (hard guard, returns error immediately).
  - NEVER uses --force or --force-with-lease.
  - Uses -u flag when set_upstream=True (the default).

Returns a dict::

    {
        "remote": str,   # e.g. "origin"
        "branch": str,   # branch pushed
        "hash":   str,   # HEAD SHA after the push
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


class GitPushTool(BaseTool):
    """Push a branch to a remote git repository."""

    name: str = "git_push"
    description: str = (
        "Push a branch to a remote. "
        "Refuses to push to 'main' or 'master'. "
        "Never uses --force or --force-with-lease. "
        "Defaults to -u (set upstream tracking branch)."
    )
    args_schema: Type[BaseModel] = GitPushArgs

    # Registry metadata (kept for DB sidecar / routes/tools.py)
    category: str = "git"
    sandbox_required: bool = True

    def _run(self, *args, **kwargs):
        raise NotImplementedError("GitPushTool is async-only; use ainvoke.")

    async def _arun(
        self,
        branch: str,
        remote: str = "origin",
        set_upstream: bool = True,
        repo_root: str | None = None,
        **kwargs,
    ) -> dict:
        t0 = time.monotonic()

        # 1. Hard guard — never push to protected branches
        if branch in PROTECTED_BRANCHES:
            return {
                "error": (
                    f"protected_branch_push_refused: "
                    f"pushing to '{branch}' is forbidden. "
                    "Use a feature branch."
                )
            }

        # 2. Resolve repo root
        try:
            root = detect_repo_root(repo_root)
        except RuntimeError as exc:
            return {"error": f"repo_detection_failed: {exc}"}

        # 3. Build push command (no --force, no --force-with-lease)
        push_args = ["push"]
        if set_upstream:
            push_args.append("-u")
        push_args += [remote, branch]

        rc, stdout, stderr = await run_git(push_args, repo_root=root, timeout=120.0)
        elapsed_ms = int((time.monotonic() - t0) * 1000)

        if rc != 0:
            return {"error": f"git_push_failed (rc={rc}): {stderr.strip()}"}

        # 4. Read HEAD SHA for the pushed commit
        rc_sha, sha_out, _ = await run_git(["rev-parse", "HEAD"], repo_root=root)
        sha = sha_out.strip() if rc_sha == 0 else "unknown"

        return {
            "remote": remote,
            "branch": branch,
            "hash": sha,
        }
