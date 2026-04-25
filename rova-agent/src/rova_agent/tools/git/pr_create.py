"""
rova_agent.tools.git.pr_create — GhPrCreateTool.

Opens a GitHub pull request via the `gh` CLI.

Auth check:
  1. If GITHUB_TOKEN env var is set, it is passed to gh implicitly.
  2. Otherwise, `gh auth status` is run to check stored credentials.
  3. If neither, returns ok=False with a clear error before touching GitHub.

gh CLI invocation::

    gh pr create
        --title <title>
        --body <body>
        --base <base>
        --head <head>
        [--draft]
        [--label <label>] ...  (one --label flag per label)

ToolResult value shape::

    {
        "pr_url":    str,
        "pr_number": int,
        "branch":    str,
    }
"""

from __future__ import annotations

import os
import time
from typing import ClassVar

from pydantic import BaseModel, Field

from rova_agent.tools.registry.base import ToolBase, ToolResult
from rova_agent.tools.git._common import detect_repo_root, run_gh, run_git


async def _check_gh_auth(cwd: "Path") -> str | None:  # noqa: F821
    """
    Return None if gh is authenticated, or a descriptive error string.
    Prefers GITHUB_TOKEN env var (fast path); falls back to `gh auth status`.
    """
    from pathlib import Path as _Path  # local import to keep module-level clean

    if os.environ.get("GITHUB_TOKEN"):
        return None  # token is present; gh CLI picks it up automatically

    rc, _, stderr = await run_gh(["auth", "status"], cwd=cwd)
    if rc == 0:
        return None  # already logged in via gh auth login

    return (
        "gh_auth_required: GITHUB_TOKEN env var is not set and `gh auth status` "
        "returned non-zero. Set GITHUB_TOKEN or run `gh auth login` before using "
        "gh_pr_create."
    )


class GhPrCreateArgs(BaseModel):
    """Arguments for GhPrCreateTool."""

    title: str = Field(..., description="PR title.")
    body: str = Field(..., description="PR body / description (markdown).")
    base: str = Field(
        default="main",
        description="Base branch the PR targets.",
    )
    head: str | None = Field(
        default=None,
        description="Head branch for the PR. Defaults to the current branch if None.",
    )
    draft: bool = Field(
        default=False,
        description="If True, open the PR as a draft.",
    )
    labels: list[str] = Field(
        default_factory=list,
        description="GitHub labels to apply (each becomes a separate --label flag).",
    )
    repo_root: str | None = Field(
        default=None,
        description="Absolute path to the git repository root. Detected from cwd if None.",
    )


class GhPrCreateTool(ToolBase):
    """Open a GitHub pull request via the gh CLI."""

    name: ClassVar[str] = "gh_pr_create"
    description: ClassVar[str] = (
        "Create a GitHub pull request from the current (or specified) branch. "
        "Requires GITHUB_TOKEN env var or `gh auth login`. "
        "Supports draft PRs and label assignment."
    )
    args_schema: ClassVar[type[BaseModel]] = GhPrCreateArgs
    requires_capability: ClassVar[list[str]] = []
    safe_class: ClassVar[str] = "side_effect"
    version: ClassVar[str] = "1.0.0"
    category: ClassVar[str] = "git"
    sandbox_required: ClassVar[bool] = True
    auth_keys: ClassVar[list[str]] = ["GITHUB_TOKEN"]

    async def invoke(
        self,
        args: GhPrCreateArgs,  # type: ignore[override]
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

        # 3. Resolve head branch (default = current branch)
        head = args.head
        if head is None:
            rc_head, head_out, head_err = await run_git(
                ["rev-parse", "--abbrev-ref", "HEAD"],
                repo_root=root,
            )
            if rc_head != 0:
                elapsed_ms = int((time.monotonic() - t0) * 1000)
                return ToolResult(
                    ok=False,
                    error=f"could_not_determine_head_branch: {head_err.strip()}",
                    elapsed_ms=elapsed_ms,
                )
            head = head_out.strip()

        # 4. Build gh pr create command
        gh_args: list[str] = [
            "pr", "create",
            "--title", args.title,
            "--body", args.body,
            "--base", args.base,
            "--head", head,
        ]
        if args.draft:
            gh_args.append("--draft")
        for label in args.labels:
            gh_args += ["--label", label]

        rc, stdout, stderr = await run_gh(gh_args, cwd=root, timeout=60.0)
        elapsed_ms = int((time.monotonic() - t0) * 1000)

        if rc != 0:
            return ToolResult(
                ok=False,
                error=f"gh_pr_create_failed (rc={rc}): {stderr.strip()}",
                elapsed_ms=elapsed_ms,
            )

        # 5. Parse output: gh prints the PR URL on stdout
        pr_url = stdout.strip().splitlines()[-1] if stdout.strip() else ""
        # Extract PR number from URL (e.g. https://github.com/org/repo/pull/42 → 42)
        pr_number: int = 0
        if "/pull/" in pr_url:
            try:
                pr_number = int(pr_url.rstrip("/").split("/pull/")[-1])
            except ValueError:
                pr_number = 0

        return ToolResult(
            ok=True,
            value={
                "pr_url": pr_url,
                "pr_number": pr_number,
                "branch": head,
            },
            elapsed_ms=elapsed_ms,
        )
