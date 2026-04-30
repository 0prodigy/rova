"""
Critic expert agent (C5).

Triggered when observer flags `discard_branch`. The critic asks the planner-role
LLM to append new plan nodes that bypass the failed branch. Done nodes are never
mutated; only appended_nodes are added.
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

PROMPT_PATH = Path(__file__).resolve().parents[3] / "prompts" / "critic.v1.md"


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


class CriticError(ValueError):
    pass


def _validate_appended(appended: list[dict], existing_ids: set[str]) -> None:
    if not isinstance(appended, list) or not (1 <= len(appended) <= 6):
        raise CriticError(f"appended_nodes length must be 1..6, got {len(appended) if isinstance(appended, list) else 'NA'}")
    seen = set()
    new_ids = {n.get("id") for n in appended}
    for node in appended:
        for k in ("id", "agent", "intent", "depends_on", "status"):
            if k not in node:
                raise CriticError(f"appended node missing {k}: {node}")
        if node["id"] in existing_ids:
            raise CriticError(f"appended id collides with existing: {node['id']}")
        if node["id"] in seen:
            raise CriticError(f"duplicate appended id: {node['id']}")
        seen.add(node["id"])
        for d in node["depends_on"]:
            if d not in existing_ids and d not in new_ids:
                raise CriticError(f"unknown dep {d!r} in appended {node['id']}")


class Critic(BaseExpertAgent):
    name = "critic"
    role = "rova-plan"
    max_iters = 2

    def __init__(self, *, llm_chat_fn=None) -> None:
        if llm_chat_fn is None:
            from rova_agent.llm import llm_chat
            llm_chat_fn = llm_chat
        self._llm = llm_chat_fn

    async def run(self, state: GoalState) -> GoalState:
        plan = list(state.get("plan", []))
        existing_ids = {n["id"] for n in plan}
        cur_id = state.get("current_node_id")
        node = next((n for n in plan if n["id"] == cur_id), None)
        intent = (node or {}).get("intent", state["goal_prompt"])

        system = _load_prompt()
        user = (
            f"goal_prompt: {state['goal_prompt']!r}\n"
            f"failing_node: {json.dumps(node, default=str)}\n"
            f"existing_node_ids: {sorted(existing_ids)}\n"
            f"intent: {intent!r}\n"
            "Output the JSON object."
        )

        last_err: str | None = None
        for attempt in range(self.max_iters):
            try:
                content = await self._llm(
                    run_id=state["run_id"], user_id=state["user_id"], role="rova-plan",
                    messages=[{"role": "system", "content": system},
                              {"role": "user", "content": user}],
                    max_tokens=1024, temperature=0.2,
                )
                payload = _extract_json(content)
                appended = payload.get("appended_nodes") or []
                _validate_appended(appended, existing_ids)
                next_id = payload.get("current_node_id") or appended[0]["id"]
                wait_reason = payload.get("wait_reason")
                if wait_reason not in (None, "replan_confirm"):
                    raise CriticError(f"bad wait_reason {wait_reason!r}")

                # Mark failing node as failed (if not already terminal)
                if node and node.get("status") not in ("done", "failed", "partial"):
                    node["status"] = "failed"

                new_plan = plan + appended

                step = {
                    "step_id": f"critic-{state.get('tick', 0)}",
                    "agent": "critic",
                    "thought": (f"Replan: appended {len(appended)} nodes")[:200],
                    "tool_call": None,
                    "outcome": {
                        "action_id": f"critic-{state.get('tick', 0)}",
                        "ok": True,
                        "value": {"appended": len(appended), "next": next_id},
                        "error": None, "elapsed_ms": 0,
                    },
                    "kpi_delta": {"appended_nodes": float(len(appended))},
                    "ts": datetime.now(timezone.utc).isoformat(),
                }

                new_status = "awaiting_human" if wait_reason == "replan_confirm" else "running"
                return {
                    **state,
                    "plan": new_plan,
                    "current_node_id": next_id,
                    "history": state.get("history", []) + [step],
                    "status": new_status,
                    "wait_reason": wait_reason,
                }
            except (json.JSONDecodeError, CriticError) as e:
                last_err = f"{type(e).__name__}: {e}"
                logger.warning("critic.retry", attempt=attempt + 1, error=last_err)

        return {
            **state,
            "status": "failed",
            "last_error": f"critic failed: {last_err}",
        }
