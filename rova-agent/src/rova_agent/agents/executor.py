"""
Executor expert agent (C4).

Per plan node:
  1. Ask LLM (rova-exec) to pick {tool, args} given node intent + tool registry.
  2. Validate args against the tool's args_schema (best-effort).
  3. Invoke via the tool's async path.
  4. On transient errors (network/429/5xx) — 2 retries with exponential backoff.
  5. On permanent errors (validation/400/egress_denied) — no retry.
  6. Append a StepRecord (with tool_call + outcome) to state.history.
  7. Increment state.tick. If tick >= tick_budget → status="blocked", wait_reason="replan_confirm".
"""
from __future__ import annotations

import asyncio
import json
import re
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

import structlog
from langchain_core.tools import BaseTool

from rova_agent.agents.base import BaseExpertAgent
from rova_agent.agents.state import GoalState

logger = structlog.get_logger(__name__)

PROMPT_PATH = Path(__file__).resolve().parents[3] / "prompts" / "executor.v1.md"

TRANSIENT_PATTERNS = (
    "timeout",
    "timed out",
    "connection reset",
    "temporarily unavailable",
    "service unavailable",
    "bad gateway",
    "rate limit",
    "429",
    "500",
    "502",
    "503",
    "504",
)


def _is_transient(err: str | None) -> bool:
    if not err:
        return False
    lower = err.lower()
    return any(p in lower for p in TRANSIENT_PATTERNS)


def _load_prompt() -> str:
    text = PROMPT_PATH.read_text()
    if text.startswith("---"):
        parts = text.split("---", 2)
        if len(parts) >= 3:
            return parts[2].strip()
    return text.strip()


def _tool_descriptions(tools: Iterable[BaseTool]) -> str:
    lines = []
    for t in tools:
        try:
            schema = t.args_schema.model_json_schema() if t.args_schema else {}
        except Exception:
            schema = {}
        props = schema.get("properties", {}) if isinstance(schema, dict) else {}
        lines.append(f"- {t.name}: {t.description}\n  args: {list(props.keys())}")
    return "\n".join(lines)


def _extract_json(text: str) -> dict:
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if fence:
        text = fence.group(1)
    return json.loads(text)


class Executor(BaseExpertAgent):
    name = "executor"
    role = "rova-exec"
    max_iters = 1
    backoff_seconds = (1.0, 4.0)

    def __init__(
        self,
        *,
        tools: list[BaseTool] | None = None,
        llm_chat_fn=None,
    ) -> None:
        if tools is None:
            from rova_agent.tools import TOOLS
            tools = list(TOOLS)
        self._tools = tools
        self._tools_by_name = {t.name: t for t in tools}
        if llm_chat_fn is None:
            from rova_agent.llm import llm_chat
            llm_chat_fn = llm_chat
        self._llm = llm_chat_fn

    async def _pick_tool(self, *, intent: str, run_id: str, user_id: str) -> dict:
        system = _load_prompt() + "\n\nAvailable tools:\n" + _tool_descriptions(self._tools)
        content = await self._llm(
            run_id=run_id, user_id=user_id, role="rova-exec",
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": f"Intent: {intent!r}. Pick exactly one tool."},
            ],
            max_tokens=400, temperature=0.0,
        )
        return _extract_json(content)

    async def _invoke_tool(self, tool: BaseTool, args: dict) -> Any:
        # All BaseTool implementations support ainvoke; fall back to invoke if not.
        if hasattr(tool, "ainvoke"):
            return await tool.ainvoke(args)
        return tool.invoke(args)

    async def run(self, state: GoalState) -> GoalState:
        cur_id = state.get("current_node_id")
        node = next((n for n in state.get("plan", []) if n["id"] == cur_id), None)
        intent = (node or {}).get("intent", state["goal_prompt"])
        run_id = state["run_id"]
        user_id = state["user_id"]
        action_id = str(uuid.uuid4())
        issued_at = datetime.now(timezone.utc).isoformat()

        # W2-T2: deterministic plans set node.tool. Honor it and build args from
        # state via the per-tool registry. Falls back to LLM pick when no
        # builder is registered or the build fails.
        preset_tool = (node or {}).get("tool") if node else None
        if preset_tool and preset_tool in self._tools_by_name:
            from rova_agent.agents.executor_args import build_args
            built = build_args(preset_tool, dict(state))
            if built is not None:
                tool_name = preset_tool
                tool_args: dict = built
                logger.info(
                    "executor.preset_tool",
                    run_id=run_id, tool=tool_name, node_id=cur_id,
                )
                return await self._invoke_and_record(
                    state=state, tool_name=tool_name, tool_args=tool_args,
                    intent=intent, action_id=action_id, issued_at=issued_at,
                    run_id=run_id, user_id=user_id,
                )

        # 1. LLM picks tool (default path)
        try:
            decision = await self._pick_tool(intent=intent, run_id=run_id, user_id=user_id)
        except Exception as e:
            logger.warning("executor.pick_tool.failed", error=str(e))
            return self._record_failure(state, action_id, issued_at, intent,
                                         f"pick_tool: {e}", elapsed_ms=0,
                                         tool_name="<none>", tool_args={})

        tool_name = decision.get("tool")
        tool_args = decision.get("args") or {}

        if not tool_name or tool_name not in self._tools_by_name:
            reason = decision.get("reason") or f"unknown_tool: {tool_name!r}"
            return self._record_failure(state, action_id, issued_at, intent, reason,
                                         elapsed_ms=0, tool_name=str(tool_name),
                                         tool_args=tool_args)

        return await self._invoke_and_record(
            state=state, tool_name=tool_name, tool_args=tool_args,
            intent=intent, action_id=action_id, issued_at=issued_at,
            run_id=run_id, user_id=user_id,
        )

    async def _invoke_and_record(
        self,
        *,
        state: GoalState,
        tool_name: str,
        tool_args: dict,
        intent: str,
        action_id: str,
        issued_at: str,
        run_id: str,
        user_id: str,
    ) -> GoalState:
        """Validate args, run with retries, append a StepRecord, advance tick."""
        tool = self._tools_by_name[tool_name]

        # Inject identity context the LLM (or arg-builder) should NOT control.
        # Many BaseTools (memory_*, ask_user, request_skill, ats_form_fill)
        # expect run_id / user_id as args; force the agent state values.
        for k, v in (("run_id", run_id), ("user_id", user_id)):
            schema = getattr(tool, "args_schema", None)
            try:
                fields = getattr(schema, "model_fields", {}) if schema else {}
            except Exception:
                fields = {}
            if k in fields:
                tool_args[k] = v

        # 2. Invoke with retries
        attempts = 0
        last_err: str | None = None
        result: Any = None
        ok = False
        start = time.monotonic()
        while attempts < 1 + len(self.backoff_seconds):
            try:
                result = await self._invoke_tool(tool, tool_args)
                ok = True
                last_err = None
                break
            except Exception as e:
                last_err = f"{type(e).__name__}: {e}"
                if not _is_transient(last_err) or attempts >= len(self.backoff_seconds):
                    break
                await asyncio.sleep(self.backoff_seconds[attempts])
                attempts += 1
        elapsed_ms = int((time.monotonic() - start) * 1000)

        # 3. Build StepRecord
        outcome_value = self._coerce_value(result) if ok else None
        step = {
            "step_id": f"executor-{state.get('tick', 0)}",
            "agent": "executor",
            "thought": (f"intent={intent} → tool={tool_name}")[:200],
            "tool_call": {
                "tool": tool_name,
                "args": tool_args,
                "action_id": action_id,
                "issued_at": issued_at,
            },
            "outcome": {
                "action_id": action_id,
                "ok": ok,
                "value": outcome_value,
                "error": last_err if not ok else None,
                "elapsed_ms": elapsed_ms,
            },
            "kpi_delta": {"executor_ok": 1.0 if ok else 0.0},
            "ts": datetime.now(timezone.utc).isoformat(),
        }

        new_tick = state.get("tick", 0) + 1
        # 4. Tick-budget guard
        new_status: Any = state.get("status", "running")
        wait_reason = state.get("wait_reason")
        if new_tick >= state.get("tick_budget", 40):
            new_status = "blocked"
            wait_reason = "replan_confirm"
        return {
            **state,
            "history": state.get("history", []) + [step],
            "tick": new_tick,
            "status": new_status,
            "wait_reason": wait_reason,
        }

    def _coerce_value(self, value: Any) -> dict:
        if isinstance(value, dict):
            return value
        if isinstance(value, str):
            return {"text": value}
        try:
            return {"value": json.loads(json.dumps(value, default=str))}
        except Exception:
            return {"repr": repr(value)}

    def _record_failure(self, state, action_id, issued_at, intent, error, *,
                         elapsed_ms, tool_name, tool_args) -> GoalState:
        step = {
            "step_id": f"executor-{state.get('tick', 0)}",
            "agent": "executor",
            "thought": (f"intent={intent} → FAILED")[:200],
            "tool_call": {"tool": tool_name, "args": tool_args,
                           "action_id": action_id, "issued_at": issued_at},
            "outcome": {"action_id": action_id, "ok": False, "value": None,
                         "error": error, "elapsed_ms": elapsed_ms},
            "kpi_delta": {"executor_ok": 0.0},
            "ts": datetime.now(timezone.utc).isoformat(),
        }
        return {
            **state,
            "history": state.get("history", []) + [step],
            "tick": state.get("tick", 0) + 1,
        }
