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

ToolResult value shape (mirrors gh JSON output)::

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
"""

from __future__ import annotations

import json
import os
import time
from typing import ClassVar

from pydantic import BaseModel, Field

from rova_agent.tools.registry.base import ToolBase, ToolResult
from rova_agent.tools.git._common import detect_repo_root, run_gh


_GH_PR_JSON_FIELDS = (
    "number,state,mergeable,reviews,url,title,headRefName,baseRefName,statusCheckRollup"
)


async def _check_gh_auth(cwd: "Path") -> str | None:  # noqa: F821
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


class GhPrStatusTool(ToolBase):
    """Query the status of a GitHub pull request via the gh CLI."""

    name: ClassVar[str] = "gh_pr_status"
    description: ClassVar[str] = (
        "Get the current state, mergeability, reviews, and CI checks for a PR. "
        "Accepts a PR number or branch name; defaults to the current branch. "
        "Requires GITHUB_TOKEN or `gh auth login`."
    )
    args_schema: ClassVar[type[BaseModel]] = GhPrStatusArgs
    requires_capability: ClassVar[list[str]] = []
    safe_class: ClassVar[str] = "read"
    version: ClassVar[str] = "1.0.0"
    category: ClassVar[str] = "git"
    sandbox_required: ClassVar[bool] = True
    auth_keys: ClassVar[list[str]] = ["GITHUB_TOKEN"]

    async def invoke(
        self,
        args: GhPrStatusArgs,  # type: ignore[override]
        *,
        run_id: str,
        user_id: str,
        action_id: str,
    ) -> ToolResult:
        t0 = time.monotonic()

        # 1. Resolve repo root
        try:
            root = detect_repo_root(args.repo_root)
        except RuntimeError as exc:
            return ToolResult(ok=False, error=f"repo_detection_failed: {exc}", elapsed_ms=0)

        # 2. Auth check
        auth_err = await _check_gh_auth(root)
        if auth_err:
            return ToolResult(ok=False, error=auth_err, elapsed_ms=0)

        # 3. Build gh pr view command
        gh_args: list[str] = ["pr", "view"]

        if args.pr_number is not None:
            gh_args.append(str(args.pr_number))
        elif args.branch is not None:
            gh_args += ["--branch", args.branch]
        # else: gh defaults to the current branch

        gh_args += ["--json", _GH_PR_JSON_FIELDS]

        rc, stdout, stderr = await run_gh(gh_args, cwd=root, timeout=30.0)
        elapsed_ms = int((time.monotonic() - t0) * 1000)

        if rc != 0:
            return ToolResult(
                ok=False,
                error=f"gh_pr_view_failed (rc={rc}): {stderr.strip()}",
                elapsed_ms=elapsed_ms,
            )

        # 4. Parse JSON response
        try:
            data: dict = json.loads(stdout)
        except json.JSONDecodeError as exc:
            return ToolResult(
                ok=False,
                error=f"gh_pr_view_parse_error: {exc} — raw: {stdout[:200]}",
                elapsed_ms=elapsed_ms,
            )

        return ToolResult(
            ok=True,
            value={
                "number": data.get("number", 0),
                "state": data.get("state", "UNKNOWN"),
                "mergeable": data.get("mergeable", "UNKNOWN"),
                "title": data.get("title", ""),
                "url": data.get("url", ""),
                "head_ref": data.get("headRefName", ""),
                "base_ref": data.get("baseRefName", ""),
                "reviews": data.get("reviews", []),
                "checks": data.get("statusCheckRollup", []),
            },
            elapsed_ms=elapsed_ms,
        )
