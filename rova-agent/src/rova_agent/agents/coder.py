"""
Coder expert agent (D1-D3).

Consumes a skill_request payload, asks the rova-exec LLM for a tool + pytest
spec, writes both files, runs the pytest in a constrained sandbox, and on
green commits + opens a PR via existing B6 git tools (git_branch, git_commit,
git_push, gh_pr_create).

Failure modes (per brief):
- 3 attempts to fix a failing test → mark request as "coder_stuck", write
  agent-workspace/02-outputs/coder-stuck-<request_id>.md, do NOT open PR.
- No GITHUB_TOKEN → still creates branch + commit locally, returns
  pr_skipped_reason="no_github_token".
"""
from __future__ import annotations

import json
import os
import re
import subprocess
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import structlog

from rova_agent.agents.base import BaseExpertAgent
from rova_agent.agents.state import GoalState

logger = structlog.get_logger(__name__)

PROMPT_PATH = Path(__file__).resolve().parents[3] / "prompts" / "coder.v1.md"
REPO_ROOT = Path(__file__).resolve().parents[4]
TOOL_DIR = REPO_ROOT / "rova-agent" / "src" / "rova_agent" / "tools" / "registry"
TEST_DIR = REPO_ROOT / "rova-agent" / "tests" / "tools"
STUCK_OUT = REPO_ROOT / "agent-workspace" / "02-outputs"


def _load_prompt() -> str:
    text = PROMPT_PATH.read_text()
    if text.startswith("---"):
        parts = text.split("---", 2)
        if len(parts) >= 3:
            return parts[2].strip()
    return text.strip()


def _extract_json(text: str) -> dict:
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if fence:
        text = fence.group(1)
    return json.loads(text)


@dataclass
class CoderResult:
    request_id: str
    tool_name: str
    branch_name: str | None
    pr_url: str | None
    pr_skipped_reason: str | None
    status: str  # "ok" | "coder_stuck" | "scaffold_only" | "no_pr"
    test_log: str
    attempts: int


class CoderError(ValueError):
    pass


def _validate_spec(spec: dict, *, existing_tool_names: set[str]) -> None:
    for k in ("tool_name", "tool_module_path", "tool_source",
              "test_module_path", "test_source"):
        if k not in spec or not isinstance(spec[k], str):
            raise CoderError(f"spec missing/invalid {k!r}")
    name = spec["tool_name"]
    if not re.fullmatch(r"[a-z][a-z0-9_]{0,31}", name):
        raise CoderError(f"bad tool_name {name!r}")
    if name in existing_tool_names:
        raise CoderError(f"tool_name collides with existing: {name!r}")
    if "BaseTool" not in spec["tool_source"]:
        raise CoderError("tool_source must subclass BaseTool")


class Coder(BaseExpertAgent):
    name = "coder"
    role = "rova-exec"
    max_iters = 3

    def __init__(
        self,
        *,
        llm_chat_fn=None,
        run_pytest_fn=None,
        git_ops=None,
        existing_tool_names: set[str] | None = None,
    ) -> None:
        if llm_chat_fn is None:
            from rova_agent.llm import llm_chat
            llm_chat_fn = llm_chat
        self._llm = llm_chat_fn
        self._run_pytest = run_pytest_fn or _run_pytest_default
        self._git = git_ops  # dict {branch, commit, push, pr_create} for testing
        self._existing_names = existing_tool_names

    def _resolve_existing_tool_names(self) -> set[str]:
        if self._existing_names is not None:
            return self._existing_names
        try:
            from rova_agent.tools import TOOLS
            return {t.name for t in TOOLS}
        except Exception:
            return set()

    async def run(self, state: GoalState) -> GoalState:
        # The state.history must contain a 'request_skill' tool_call to know
        # what to build; alternatively the wait_ref carries the request id.
        request = self._extract_request(state)
        result = await self.run_request(
            request=request,
            run_id=state["run_id"], user_id=state["user_id"],
        )
        step = {
            "step_id": f"coder-{state.get('tick', 0)}",
            "agent": "coder",
            "thought": (f"Coder: {result.status} for {result.tool_name}")[:200],
            "tool_call": None,
            "outcome": {
                "action_id": result.request_id,
                "ok": result.status == "ok",
                "value": {
                    "branch": result.branch_name,
                    "pr_url": result.pr_url,
                    "tool_name": result.tool_name,
                    "attempts": result.attempts,
                    "pr_skipped_reason": result.pr_skipped_reason,
                },
                "error": None if result.status == "ok" else result.status,
                "elapsed_ms": 0,
            },
            "kpi_delta": {"coder_ok": 1.0 if result.status == "ok" else 0.0},
            "ts": datetime.now(timezone.utc).isoformat(),
        }
        return {
            **state,
            "history": state.get("history", []) + [step],
            "tick": state.get("tick", 0) + 1,
        }

    @staticmethod
    def _extract_request(state: GoalState) -> dict:
        for h in reversed(state.get("history", [])):
            tc = h.get("tool_call") or {}
            if tc.get("tool") == "request_skill":
                return tc.get("args") or {}
        return {
            "request_id": state.get("wait_ref") or "unknown",
            "name": "missing_skill",
            "intent": state.get("goal_prompt", ""),
            "example_args": {},
            "example_return": {},
        }

    async def run_request(
        self,
        *,
        request: dict,
        run_id: str,
        user_id: str,
    ) -> CoderResult:
        request_id = request.get("request_id") or request.get("skill_request_id") or "synthetic"
        existing_names = self._resolve_existing_tool_names()

        last_log = ""
        for attempt in range(1, self.max_iters + 1):
            try:
                spec = await self._draft_spec(
                    request=request, attempt=attempt, last_log=last_log,
                    run_id=run_id, user_id=user_id,
                )
                _validate_spec(spec, existing_tool_names=existing_names)
            except (json.JSONDecodeError, CoderError) as e:
                last_log = f"draft_error: {type(e).__name__}: {e}"
                logger.warning("coder.draft_failed", attempt=attempt, error=last_log)
                continue

            # Write files
            tool_path = REPO_ROOT / spec["tool_module_path"]
            test_path = REPO_ROOT / spec["test_module_path"]
            tool_path.parent.mkdir(parents=True, exist_ok=True)
            test_path.parent.mkdir(parents=True, exist_ok=True)
            tool_path.write_text(spec["tool_source"])
            test_path.write_text(spec["test_source"])
            logger.info("coder.files_written",
                         tool=str(tool_path), test=str(test_path))

            # Run the pytest for this single test file
            ok, log = await self._run_pytest(test_path=test_path)
            last_log = log
            if ok:
                # Commit + PR
                branch, pr_url, pr_skipped = await self._open_pr(
                    request_id=request_id, spec=spec, test_log=log,
                )
                return CoderResult(
                    request_id=request_id,
                    tool_name=spec["tool_name"],
                    branch_name=branch,
                    pr_url=pr_url,
                    pr_skipped_reason=pr_skipped,
                    status="ok" if pr_url else "no_pr",
                    test_log=log,
                    attempts=attempt,
                )

        # Stuck — write the report
        STUCK_OUT.mkdir(parents=True, exist_ok=True)
        stuck = STUCK_OUT / f"coder-stuck-{request_id}.md"
        stuck.write_text(
            f"# Coder stuck on {request_id}\n\n"
            f"Tried {self.max_iters} attempts. Last log:\n\n```\n{last_log}\n```\n"
        )
        return CoderResult(
            request_id=request_id,
            tool_name=request.get("name") or "unknown",
            branch_name=None, pr_url=None,
            pr_skipped_reason="coder_stuck",
            status="coder_stuck",
            test_log=last_log,
            attempts=self.max_iters,
        )

    async def _draft_spec(
        self, *, request: dict, attempt: int, last_log: str,
        run_id: str, user_id: str,
    ) -> dict:
        system = _load_prompt()
        user = (
            f"skill_request: {json.dumps(request, default=str)[:4000]}\n"
            f"attempt: {attempt}\n"
            f"prior_failure_log: {last_log[:2000]}\n"
            "Output the JSON spec."
        )
        text = await self._llm(
            run_id=run_id, user_id=user_id, role="rova-exec",
            messages=[{"role": "system", "content": system},
                      {"role": "user", "content": user}],
            max_tokens=4096, temperature=0.3,
        )
        return _extract_json(text)

    async def _open_pr(
        self, *, request_id: str, spec: dict, test_log: str,
    ) -> tuple[str | None, str | None, str | None]:
        """Returns (branch_name, pr_url, pr_skipped_reason)."""
        short = (request_id or "x")[:8]
        branch = f"auto/skill-{short}"
        commit_msg = f"coder(auto): add skill {spec['tool_name']} per request {request_id}"
        title = f"[auto-skill] {spec['tool_name']}: {(spec.get('intent') or '')[:60]}"
        body = (
            f"## Request\n\n`{request_id}`\n\n"
            f"## Tool\n\n- name: `{spec['tool_name']}`\n"
            f"- module: `{spec['tool_module_path']}`\n\n"
            f"## Tests\n\n```\n{test_log[-2000:]}\n```\n"
        )

        if self._git is not None:  # injected for tests
            try:
                self._git["branch"](branch)
                self._git["commit"](commit_msg)
                if not os.environ.get("GITHUB_TOKEN"):
                    return branch, None, "no_github_token"
                self._git["push"](branch)
                pr_url = self._git["pr_create"](title=title, body=body, branch=branch)
                return branch, pr_url, None
            except Exception as e:
                logger.warning("coder.git_inject_failed", error=str(e))
                return branch, None, f"git_error: {e}"

        # Real path uses subprocess against the repo
        try:
            subprocess.run(["git", "-C", str(REPO_ROOT), "checkout", "-b", branch],
                           check=True, capture_output=True)
            subprocess.run(["git", "-C", str(REPO_ROOT), "add",
                             spec["tool_module_path"], spec["test_module_path"]],
                           check=True, capture_output=True)
            subprocess.run(["git", "-C", str(REPO_ROOT), "commit", "-m", commit_msg],
                           check=True, capture_output=True)
        except subprocess.CalledProcessError as e:
            return None, None, f"git_error: {e.stderr.decode(errors='replace')[:200]}"

        if not os.environ.get("GITHUB_TOKEN"):
            return branch, None, "no_github_token"
        # Real PR creation deferred — would invoke GhPrCreateTool.ainvoke here.
        return branch, None, "pr_create_not_wired_in_env"


async def _run_pytest_default(*, test_path: Path) -> tuple[bool, str]:
    """Run a single pytest file and return (ok, log_tail)."""
    try:
        proc = subprocess.run(
            ["uv", "run", "pytest", str(test_path), "-q", "--tb=short"],
            cwd=REPO_ROOT / "rova-agent",
            capture_output=True, text=True, timeout=120,
        )
        log = (proc.stdout or "") + (proc.stderr or "")
        return proc.returncode == 0, log[-4000:]
    except Exception as e:
        return False, f"pytest_runner_error: {e}"
