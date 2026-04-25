"""
rova_agent.tools.git.pr_status — GhPrStatusTool.

Queries the status of a GitHub pull request via the `gh` CLI.

Lookup strategy (in order):
  1. If pr_number is provided, use: gh pr view <pr_number> --json ...
  2. Else if branch is provided, use: gh pr view --json ... (gh resolves from branch)
  3. Else query the PR for the current branch.

gh CLI invocation::

    gh pr view [<pr_number>|--branch <branch>]
        --json number,state,mergeable,reviews,url,title,headRefName,baseRefName,checks

Returns a dict (mirrors gh JSON output)::

    {
        "number":       int,
        "state":        str,         # "OPEN" | "CLOSED" | "MERGED"
        "mergeable":    str,         # "MERGEABLE" | "CONFLICTING" | "UNKNOWN"
        "title":        str,
        "url":          str,
        "head_ref":     str,
        "base_ref":     str,
        "reviews":      list[dict],  # raw review objects from gh
        "checks":       list[dict],  # raw check objects from gh
    }

On failure returns a dict::

    {"error": str}
"""

from __future__ import annotations

import json
import os
import time
from typing import Type

from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

from rova_agent.tools.git._common import detect_repo_root, run_gh


_GH_PR_JSON_FIELDS = (
    "number,state,mergeable,reviews,url,title,headRefName,baseRefName,statusCheckRollup"
)


async def _check_gh_auth(cwd) -> str | None:
    """Return None if authenticated, or a descriptive error string."""
    if os.environ.get("GITHUB_TOKEN"):
        return None
    rc, _, _ = await run_gh(["auth", "status"], cwd=cwd)
    if rc == 0:
        return None
    return (
        "gh_auth_required: GITHUB_TOKEN env var is not set and `gh auth status` "
        "returned non-zero."
    )


class GhPrStatusArgs(BaseModel):
    """Arguments for GhPrStatusTool."""

    pr_number: int | None = Field(
        default=None,
        description="PR number to query. If None, `branch` is used (or current branch).",
    )
    branch: str | None = Field(
        default=None,
        description=(
            "Branch name to find the associated PR for. "
            "If both pr_number and branch are None, the current branch is used."
        ),
    )
    repo_root: str | None = Field(
        default=None,
        description="Absolute path to the git repository root. Detected from cwd if None.",
    )


class GhPrStatusTool(BaseTool):
    """Query the status of a GitHub pull request via the gh CLI."""

    name: str = "gh_pr_status"
    description: str = (
        "Get the current state, mergeability, reviews, and CI checks for a PR. "
        "Accepts a PR number or branch name; defaults to the current branch. "
        "Requires GITHUB_TOKEN or `gh auth login`."
    )
    args_schema: Type[BaseModel] = GhPrStatusArgs

    # Registry metadata (kept for DB sidecar / routes/tools.py)
    category: str = "git"
    sandbox_required: bool = True
    auth_keys: list[str] = ["GITHUB_TOKEN"]

    def _run(self, *args, **kwargs):
        raise NotImplementedError("GhPrStatusTool is async-only; use ainvoke.")

    async def _arun(
        self,
        pr_number: int | None = None,
        branch: str | None = None,
        repo_root: str | None = None,
        **kwargs,
    ) -> dict:
        t0 = time.monotonic()

        # 1. Resolve repo root
        try:
            root = detect_repo_root(repo_root)
        except RuntimeError as exc:
            return {"error": f"repo_detection_failed: {exc}"}

        # 2. Auth check
        auth_err = await _check_gh_auth(root)
        if auth_err:
            return {"error": auth_err}

        # 3. Build gh pr view command
        gh_args: list[str] = ["pr", "view"]

        if pr_number is not None:
            gh_args.append(str(pr_number))
        elif branch is not None:
            gh_args += ["--branch", branch]
        # else: gh defaults to the current branch

        gh_args += ["--json", _GH_PR_JSON_FIELDS]

        rc, stdout, stderr = await run_gh(gh_args, cwd=root, timeout=30.0)
        elapsed_ms = int((time.monotonic() - t0) * 1000)

        if rc != 0:
            return {"error": f"gh_pr_view_failed (rc={rc}): {stderr.strip()}"}

        # 4. Parse JSON response
        try:
            data: dict = json.loads(stdout)
        except json.JSONDecodeError as exc:
            return {"error": f"gh_pr_view_parse_error: {exc} — raw: {stdout[:200]}"}

        return {
            "number": data.get("number", 0),
            "state": data.get("state", "UNKNOWN"),
            "mergeable": data.get("mergeable", "UNKNOWN"),
            "title": data.get("title", ""),
            "url": data.get("url", ""),
            "head_ref": data.get("headRefName", ""),
            "base_ref": data.get("baseRefName", ""),
            "reviews": data.get("reviews", []),
            "checks": data.get("statusCheckRollup", []),
        }
