"""
Observer expert agent (C5).

Inspects the latest StepRecord, classifies the plan node as done|failed|partial,
emits a kpi_delta, and tracks consecutive non-done outcomes per node id. After
2 consecutive partial/failed → flags `discard_branch=True` so Critic can replan.
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path

import structlog

from rova_agent.agents.base import BaseExpertAgent
from rova_agent.agents.state import GoalState

logger = structlog.get_logger(__name__)

PROMPT_PATH = Path(__file__).resolve().parents[3] / "prompts" / "observer.v1.md"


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


class Observer(BaseExpertAgent):
    name = "observer"
    role = "rova-classify"
    max_iters = 1
    regression_threshold = 2

    def __init__(self, *, llm_chat_fn=None) -> None:
        if llm_chat_fn is None:
            from rova_agent.llm import llm_chat
            llm_chat_fn = llm_chat
        self._llm = llm_chat_fn

    async def _classify(
        self,
        *,
        step: dict,
        intent: str,
        run_id: str,
        user_id: str,
        node: dict | None = None,
    ) -> dict:
        # Heuristic short-circuit on missing outcome
        outcome = step.get("outcome") or {}
        if outcome.get("ok") is False:
            return {"node_status": "failed", "kpi_delta": {"observer": -1.0},
                    "regression": False, "rationale": "outcome.ok=false"}
        # Heuristic short-circuit (W2-T2): when a deterministic plan node
        # (one that carries a `tool` field, set by Planner._run_deterministic
        # for the 5 fleet kinds) ran successfully, mark done without an LLM
        # judgment. The LLM observer otherwise penalizes empty-by-design
        # results (e.g. memory_search / swipe_match returning [] on a fresh
        # user) as "partial", which trips the regression threshold and
        # triggers a critic loop. The tool's contract — outcome.ok=True —
        # already says it ran correctly. Non-deterministic plans (LLM-picked
        # tools) still go through the LLM observer to enforce intent match.
        if outcome.get("ok") is True and node and node.get("tool"):
            return {"node_status": "done",
                    "kpi_delta": {"observer": 1.0},
                    "regression": False,
                    "rationale": f"preset_tool={node.get('tool')} ok"}
        system = _load_prompt()
        user = (
            f"intent: {intent!r}\n"
            f"step: {json.dumps(step, default=str)[:4000]}\n"
            "Classify."
        )
        try:
            content = await self._llm(
                run_id=run_id, user_id=user_id, role="rova-classify",
                messages=[{"role": "system", "content": system},
                          {"role": "user", "content": user}],
                max_tokens=256, temperature=0.0,
            )
            return _extract_json(content)
        except Exception as e:
            logger.warning("observer.llm_failed", error=str(e))
            # Fall back: treat ok=true as partial, ok=false as failed
            return {
                "node_status": "partial" if outcome.get("ok") else "failed",
                "kpi_delta": {"observer": 0.0},
                "regression": False,
                "rationale": f"fallback: {type(e).__name__}",
            }

    async def run(self, state: GoalState) -> GoalState:
        history = state.get("history", [])
        if not history:
            return state
        last = history[-1]
        cur_id = state.get("current_node_id")
        plan = list(state.get("plan", []))
        node = next((n for n in plan if n["id"] == cur_id), None)
        intent = (node or {}).get("intent", state["goal_prompt"])

        verdict = await self._classify(
            step=last, intent=intent,
            run_id=state["run_id"], user_id=state["user_id"],
            node=node,
        )
        node_status = verdict.get("node_status", "partial")
        kpi_delta = verdict.get("kpi_delta") or {}
        logger.info(
            "observer.verdict",
            run_id=state["run_id"],
            node_id=cur_id,
            tick=state.get("tick", 0),
            step_agent=last.get("agent"),
            step_tool=(last.get("tool_call") or {}).get("tool"),
            outcome_ok=(last.get("outcome") or {}).get("ok"),
            node_status=node_status,
            rationale=(verdict.get("rationale") or "")[:200],
        )

        # Update plan node status
        if node:
            node["status"] = node_status

        # Compute regression: how many consecutive non-done observer verdicts
        # against this same node id?
        consecutive_non_done = 0
        for h in reversed(history):
            if h.get("agent") == "observer":
                ndelta = (h.get("kpi_delta") or {}).get("node_status")
                if ndelta in ("partial", "failed"):
                    consecutive_non_done += 1
                elif ndelta == "done":
                    break
            if consecutive_non_done >= self.regression_threshold:
                break
        if node_status in ("partial", "failed"):
            consecutive_non_done += 1

        discard_branch = consecutive_non_done >= self.regression_threshold

        step_record = {
            "step_id": f"observer-{state.get('tick', 0)}",
            "agent": "observer",
            "thought": (verdict.get("rationale") or f"verdict: {node_status}")[:200],
            "tool_call": None,
            "outcome": {
                "action_id": f"observer-{state.get('tick', 0)}",
                "ok": node_status == "done",
                "value": {"node_id": cur_id, "node_status": node_status,
                          "discard_branch": discard_branch,
                          "consecutive_non_done": consecutive_non_done},
                "error": None,
                "elapsed_ms": 0,
            },
            "kpi_delta": {**kpi_delta, "node_status": node_status},
            "ts": datetime.now(timezone.utc).isoformat(),
        }

        # Decide next node + status
        next_node = None
        if not discard_branch and node_status == "done":
            next_node = self._next_pending(plan)

        new_status = state.get("status", "running")
        if discard_branch:
            new_status = "blocked"
        elif next_node is None and plan and all(n.get("status") == "done" for n in plan):
            new_status = "done"
            cur_id = None

        return {
            **state,
            "plan": plan,
            "current_node_id": next_node["id"] if next_node else cur_id,
            "history": history + [step_record],
            "status": new_status,
        }

    @staticmethod
    def _next_pending(plan: list[dict]) -> dict | None:
        for n in plan:
            if n.get("status") == "pending":
                deps = n.get("depends_on") or []
                if all(any(p["id"] == d and p.get("status") == "done" for p in plan) for d in deps):
                    return n
        # Fallback: any pending with no resolved deps
        for n in plan:
            if n.get("status") == "pending":
                return n
        return None
