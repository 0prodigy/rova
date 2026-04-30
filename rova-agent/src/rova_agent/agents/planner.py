"""
Planner expert agent (C2).

Takes the goal_prompt + (resumed) intake answers, calls LiteLLM via the
rova-plan role, parses the JSON plan, validates it, writes it onto the state.

Contract (locked):
  state.prereq_spec = {"required":[...], "accelerator":[...], "informational":[...]}
  state.plan        = [{id, agent, intent, depends_on:[id], status:"pending"}]
  state.goal_kind   = "career"|"social"|"personal"|"other"

Hard rules:
  - Plan length 4..20.
  - Every plan node's `agent` is in PLAN_AGENTS.
  - At least one of {researcher, executor, hitl_composer, observer}.
  - Career goals require {resume, target_roles, geography} in prereq_spec.required.
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import structlog

from rova_agent.agents.base import BaseExpertAgent
from rova_agent.agents.state import GoalState
from rova_agent.llm import llm_chat

logger = structlog.get_logger(__name__)

PLAN_AGENTS = {"researcher", "executor", "observer", "critic", "hitl_composer", "learner", "coder"}
REQUIRED_AGENTS = {"researcher", "executor", "hitl_composer", "observer"}

# W2-T2 fleet kinds — deterministic plans bypassing the LLM planner. Every
# plan must include {researcher, executor, hitl_composer, observer} to satisfy
# `_validate_plan`. `tool` field is honored by Executor.run when present.
DETERMINISTIC_GOAL_KINDS = {
    "creator_setup",
    "creator_compose",
    "creator_adapt_post",
    "creator_schedule_post",
    "portal_scan",
}


def _deterministic_prereq(kind: str) -> dict:
    """Real prereq specs for the 5 fleet kinds. UI shows these to gate `start`."""
    if kind == "creator_setup":
        return {
            "required": ["voice_samples"],
            "accelerator": [],
            "informational": ["niche", "audience"],
        }
    if kind == "creator_compose":
        return {
            "required": ["topic", "platform"],
            "accelerator": ["voice_profile_id"],
            "informational": ["cta"],
        }
    if kind == "creator_adapt_post":
        return {
            "required": ["source_text", "target_platform"],
            "accelerator": ["voice_profile_id"],
            "informational": [],
        }
    if kind == "creator_schedule_post":
        return {
            "required": ["body", "platform", "scheduled_for"],
            "accelerator": ["voice_profile_id"],
            "informational": ["hashtags"],
        }
    if kind == "portal_scan":
        return {
            "required": ["target_roles"],
            "accelerator": [],
            "informational": ["geography", "archetype"],
        }
    return {"required": [], "accelerator": [], "informational": []}


def _deterministic_plan(kind: str) -> list[dict]:
    """Return a fixed plan whose nodes carry an explicit `tool` field where the
    executor should bypass LLM tool-pick. Validator-compliant by construction:
    contains researcher/executor/hitl_composer/observer in every plan, ≥4 nodes.
    """
    if kind == "creator_setup":
        return [
            {"id": "n1", "agent": "researcher", "intent": "Recall any prior voice patterns",
             "tool": "memory_search", "depends_on": [], "status": "pending"},
            {"id": "n2", "agent": "executor", "intent": "Analyze brand-voice samples → profile",
             "tool": "brand_voice_analyze", "depends_on": ["n1"], "status": "pending"},
            {"id": "n3", "agent": "hitl_composer", "intent": "Show discovered voice profile for approval",
             "depends_on": ["n2"], "status": "pending"},
            {"id": "n4", "agent": "observer", "intent": "Verify profile shape", "depends_on": ["n3"],
             "status": "pending"},
        ]
    if kind == "creator_compose":
        return [
            {"id": "n1", "agent": "researcher", "intent": "Recall similar swipe-file patterns",
             "tool": "memory_search", "depends_on": [], "status": "pending"},
            {"id": "n2", "agent": "executor", "intent": "Recall top swipe matches for this topic",
             "tool": "swipe_match", "depends_on": ["n1"], "status": "pending"},
            {"id": "n3", "agent": "executor", "intent": "Compose per-platform draft",
             "tool": "post_compose", "depends_on": ["n2"], "status": "pending"},
            {"id": "n4", "agent": "executor", "intent": "Score draft against brand voice",
             "tool": "brand_voice_match", "depends_on": ["n3"], "status": "pending"},
            {"id": "n5", "agent": "hitl_composer", "intent": "Surface draft + score as approval card",
             "depends_on": ["n4"], "status": "pending"},
            {"id": "n6", "agent": "observer", "intent": "Verify final draft", "depends_on": ["n5"],
             "status": "pending"},
        ]
    if kind == "creator_adapt_post":
        return [
            {"id": "n1", "agent": "researcher", "intent": "Recall related patterns",
             "tool": "memory_search", "depends_on": [], "status": "pending"},
            {"id": "n2", "agent": "executor", "intent": "Find swipe matches for source post",
             "tool": "swipe_match", "depends_on": ["n1"], "status": "pending"},
            {"id": "n3", "agent": "executor", "intent": "Adapt source to target platform's voice",
             "tool": "post_compose", "depends_on": ["n2"], "status": "pending"},
            {"id": "n4", "agent": "executor", "intent": "Score adaptation",
             "tool": "brand_voice_match", "depends_on": ["n3"], "status": "pending"},
            {"id": "n5", "agent": "hitl_composer", "intent": "Surface adapted draft for approval",
             "depends_on": ["n4"], "status": "pending"},
            {"id": "n6", "agent": "observer", "intent": "Verify adaptation", "depends_on": ["n5"],
             "status": "pending"},
        ]
    if kind == "creator_schedule_post":
        return [
            {"id": "n1", "agent": "researcher", "intent": "Recall prior scheduling patterns",
             "tool": "memory_search", "depends_on": [], "status": "pending"},
            {"id": "n2", "agent": "executor", "intent": "Validate body and persist scheduled creator_post",
             "tool": "creator_schedule", "depends_on": ["n1"], "status": "pending"},
            {"id": "n3", "agent": "executor", "intent": "Build copy-paste publish payload",
             "tool": "post_publish", "depends_on": ["n2"], "status": "pending"},
            {"id": "n4", "agent": "hitl_composer", "intent": "Confirm schedule with user",
             "depends_on": ["n3"], "status": "pending"},
            {"id": "n5", "agent": "observer", "intent": "Verify scheduled row",
             "depends_on": ["n4"], "status": "pending"},
        ]
    if kind == "portal_scan":
        # Inline single-job scoring at n3 was wrong-shape: it called
        # profile_match with {user_id, resume_id, scan_results} but the tool
        # expects {resume, jd, weights}. Real match scoring happens in the
        # W2-T3 background workflow (event rova/career.match_scoring,
        # 50-job chunks). Here we just emit a card listing the top-N from
        # the scan and point the user at "Run match" on the dashboard.
        return [
            {"id": "n1", "agent": "researcher", "intent": "Recall prior scan results",
             "tool": "memory_search", "depends_on": [], "status": "pending"},
            {"id": "n2", "agent": "executor", "intent": "Scan enabled company portals for new jobs",
             "tool": "portals_scan", "depends_on": ["n1"], "status": "pending"},
            {"id": "n3", "agent": "hitl_composer",
             "intent": "Compose approval card titled 'Top jobs from your scan' listing the top "
                        "10 results from n2 (company name, title, apply link). The card's "
                        "instructions must say: \"Click 'Run match' on the dashboard to "
                        "background-score these against your resume.\"",
             "depends_on": ["n2"], "status": "pending"},
            {"id": "n4", "agent": "observer", "intent": "Verify scan completion",
             "depends_on": ["n3"], "status": "pending"},
        ]
    return []


PROMPT_PATH = Path(__file__).resolve().parents[3] / "prompts" / "planner.v1.md"


def _load_prompt() -> str:
    text = PROMPT_PATH.read_text()
    # strip frontmatter
    if text.startswith("---"):
        parts = text.split("---", 2)
        if len(parts) >= 3:
            return parts[2].strip()
    return text.strip()


def _extract_json(text: str) -> dict:
    text = text.strip()
    # tolerate fenced code
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if fence:
        text = fence.group(1)
    return json.loads(text)


class PlannerError(ValueError):
    pass


def _validate_plan(plan: list[dict]) -> None:
    if not isinstance(plan, list) or not (4 <= len(plan) <= 20):
        raise PlannerError(f"plan length {len(plan) if isinstance(plan, list) else 'NA'} not in 4..20")
    ids = set()
    for node in plan:
        for key in ("id", "agent", "intent", "depends_on", "status"):
            if key not in node:
                raise PlannerError(f"plan node missing {key!r}: {node}")
        if node["agent"] not in PLAN_AGENTS:
            raise PlannerError(f"unknown agent {node['agent']!r}")
        if node["status"] != "pending":
            raise PlannerError(f"node status must be pending, got {node['status']!r}")
        if node["id"] in ids:
            raise PlannerError(f"duplicate node id {node['id']!r}")
        ids.add(node["id"])
    for node in plan:
        for dep in node["depends_on"]:
            if dep not in ids:
                raise PlannerError(f"unknown dep {dep!r} in node {node['id']!r}")
    seen_agents = {n["agent"] for n in plan}
    missing = REQUIRED_AGENTS - seen_agents
    if missing:
        raise PlannerError(f"plan missing required agents {missing}")


def _validate_prereq_spec(spec: dict, goal_kind: str) -> None:
    for key in ("required", "accelerator", "informational"):
        if key not in spec or not isinstance(spec[key], list):
            raise PlannerError(f"prereq_spec.{key} missing/not a list")
    if goal_kind == "career":
        need = {"resume", "target_roles", "geography"}
        if not need.issubset(set(spec["required"])):
            raise PlannerError(f"career prereq_spec.required must include {need}")
    if goal_kind == "social":
        need = {"platform", "niche", "weekly_cadence"}
        if not need.issubset(set(spec["required"])):
            raise PlannerError(f"social prereq_spec.required must include {need}")


class Planner(BaseExpertAgent):
    name = "planner"
    role = "rova-plan"
    max_iters = 3

    def __init__(self, *, llm_chat_fn=None) -> None:
        # Inject for tests; default uses real LiteLLM client.
        self._llm = llm_chat_fn or llm_chat

    async def run(self, state: GoalState) -> GoalState:
        # W2-T2: deterministic plans for fleet kinds bypass the LLM entirely.
        # Plan + prereq_spec are fixed code, not a prompt. Cheaper, faster, and
        # the executor still drives the real tools (LLM calls happen INSIDE the
        # tools, not at planning time).
        goal_kind_hint = state.get("goal_kind") or "other"
        if goal_kind_hint in DETERMINISTIC_GOAL_KINDS:
            return self._run_deterministic(state, kind=goal_kind_hint)

        # If resumed from intake interrupt with answers in prereq_spec, the planner
        # uses them. Otherwise it generates a prereq_spec.
        intake_answers = state.get("prereq_spec") or {}
        system_prompt = _load_prompt()
        user_prompt = (
            f"goal_prompt: {state['goal_prompt']!r}\n"
            f"goal_kind_hint: {state.get('goal_kind') or 'other'}\n"
            f"intake_answers: {json.dumps(intake_answers)}\n"
            "Output the JSON object now."
        )

        last_err: str | None = None
        for attempt in range(self.max_iters):
            try:
                content = await self._llm(
                    run_id=state["run_id"],
                    user_id=state["user_id"],
                    role="rova-plan",
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    max_tokens=2048,
                    temperature=0.2,
                )
                payload = _extract_json(content)
                goal_kind = payload.get("goal_kind") or state.get("goal_kind") or "other"
                if goal_kind not in {"career", "social", "personal", "other"}:
                    raise PlannerError(f"bad goal_kind {goal_kind!r}")
                prereq_spec = payload.get("prereq_spec") or {}
                _validate_prereq_spec(prereq_spec, goal_kind)
                plan = payload.get("plan") or []
                _validate_plan(plan)

                missing_required = [
                    k for k in prereq_spec["required"]
                    if k not in (intake_answers.get("required_values") or {})
                ]
                # If user has not yet supplied required values, mark for HITL.
                wait_reason = None
                wait_ref = None
                status: Any = "running"
                if missing_required:
                    wait_reason = "prereq_fix"
                    wait_ref = ",".join(missing_required)
                    status = "awaiting_human"

                logger.info(
                    "planner.done",
                    run_id=state["run_id"],
                    goal_kind=goal_kind,
                    plan_len=len(plan),
                    missing_required=missing_required,
                    attempt=attempt + 1,
                )
                return {
                    **state,
                    "goal_kind": goal_kind,
                    "prereq_spec": prereq_spec,
                    "plan": plan,
                    "current_node_id": plan[0]["id"],
                    "status": status,
                    "wait_reason": wait_reason,
                    "wait_ref": wait_ref,
                    "history": state.get("history", []) + [
                        {
                            "step_id": f"plan-{state.get('tick', 0)}",
                            "agent": "planner",
                            "thought": (f"Planned {len(plan)} nodes for {goal_kind} goal.")[:200],
                            "tool_call": None,
                            "outcome": None,
                            "kpi_delta": {"plan_nodes": float(len(plan))},
                            "ts": datetime.now(timezone.utc).isoformat(),
                        }
                    ],
                }
            except (json.JSONDecodeError, PlannerError) as e:
                last_err = f"{type(e).__name__}: {e}"
                logger.warning("planner.retry", attempt=attempt + 1, error=last_err)
                continue

        # All attempts exhausted
        return {
            **state,
            "status": "failed",
            "last_error": f"planner failed after {self.max_iters} attempts: {last_err}",
        }

    def _run_deterministic(self, state: GoalState, *, kind: str) -> GoalState:
        """Build a fixed plan + prereq spec for a fleet goal kind. No LLM call.

        Honors required_values gating: if any prereq.required key is missing
        from intake_answers.required_values the run is parked at
        wait_reason='prereq_fix' just like the LLM path.
        """
        prereq_spec = _deterministic_prereq(kind)
        plan = _deterministic_plan(kind)
        # Validator-first: catches drift in the deterministic plans above.
        _validate_plan(plan)

        intake_answers = state.get("prereq_spec") or {}
        provided = (intake_answers.get("required_values")
                     or state.get("prereq_spec", {}).get("required_values")
                     or {})
        missing_required = [k for k in prereq_spec["required"] if k not in provided]

        wait_reason: Any = None
        wait_ref: str | None = None
        status: Any = "running"
        if missing_required:
            wait_reason = "prereq_fix"
            wait_ref = ",".join(missing_required)
            status = "awaiting_human"

        # Preserve any required_values the caller already supplied.
        merged_prereq = {**prereq_spec}
        if provided:
            merged_prereq["required_values"] = provided

        logger.info(
            "planner.deterministic.done",
            run_id=state["run_id"],
            goal_kind=kind,
            plan_len=len(plan),
            missing_required=missing_required,
        )
        return {
            **state,
            "goal_kind": kind,
            "prereq_spec": merged_prereq,
            "plan": plan,
            "current_node_id": plan[0]["id"],
            "status": status,
            "wait_reason": wait_reason,
            "wait_ref": wait_ref,
            "history": state.get("history", []) + [
                {
                    "step_id": f"plan-{state.get('tick', 0)}",
                    "agent": "planner",
                    "thought": (f"Deterministic plan ({kind}): {len(plan)} nodes.")[:200],
                    "tool_call": None,
                    "outcome": None,
                    "kpi_delta": {"plan_nodes": float(len(plan))},
                    "ts": datetime.now(timezone.utc).isoformat(),
                }
            ],
        }
