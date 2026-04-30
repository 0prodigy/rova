"""
GoalState — the single state type passed between LangGraph nodes (F1 contract).

Sub-agents return a partial dict that LangGraph reducer-merges into the
canonical state. Mutations are NEVER in-place; agents always return a new dict.

Karpathy doctrine notes:
  - thought ≤ 200 chars
  - tick_budget caps total executor invocations (default 40)
  - history is append-only; observer marks plan node status, not history
"""
from __future__ import annotations

from typing import Literal, Optional, TypedDict


class ToolCall(TypedDict):
    tool: str
    args: dict
    action_id: str
    issued_at: str


class ToolOutcome(TypedDict):
    action_id: str
    ok: bool
    value: Optional[dict]
    error: Optional[str]
    elapsed_ms: int


class StepRecord(TypedDict):
    step_id: str
    agent: str
    thought: str
    tool_call: Optional[ToolCall]
    outcome: Optional[ToolOutcome]
    kpi_delta: dict
    ts: str


class CopyCard(TypedDict):
    card_id: str
    title: str
    body: str
    destination_url: Optional[str]
    instructions: str
    confirm_action: Literal["i_did_it", "skip", "reject"]
    created_at: str


GoalKind = Literal[
    "career",
    "social",
    "personal",
    "other",
    # Wave-2 fleet kinds (W2-T2): drive deterministic plans bypassing the LLM
    # planner. Validated path: routes/goals.py → goal.activated → Planner.run
    # special-case → Executor honoring node.tool.
    "creator_setup",
    "creator_compose",
    "creator_adapt_post",
    "creator_schedule_post",
    "portal_scan",
]
# Canonical run-state enum (post-pivot). Mirrors the agent_run_status enum in
# supabase/migrations/20260501000000_001_baseline.sql §4.2.
GoalStatus = Literal[
    "queued",
    "intake",
    "planning",
    "running",
    "awaiting_tool",
    "awaiting_human",
    "blocked",
    "paused",
    "done",
    "failed",
    "cancelled",
]
# Canonical wait-reason enum. Mirrors agent_wait_reason in baseline §4.3.
WaitReason = Literal["none", "intake", "prereq_fix", "approval", "replan_confirm"]


class GoalState(TypedDict):
    # Identity
    run_id: str
    user_id: str
    goal_prompt: str
    goal_kind: GoalKind

    # Plan
    prereq_spec: dict
    plan: list[dict]
    current_node_id: Optional[str]

    # Execution
    history: list[StepRecord]
    tick: int
    tick_budget: int

    # Outputs
    cards: list[CopyCard]
    skills_requested: list[str]
    learned_patterns: list[dict]

    # Status
    status: GoalStatus
    wait_reason: Optional[WaitReason]
    wait_ref: Optional[str]
    last_error: Optional[str]


def make_initial_state(
    *,
    run_id: str,
    user_id: str,
    goal_prompt: str,
    goal_kind: GoalKind = "other",
    tick_budget: int = 40,
) -> GoalState:
    return {
        "run_id": run_id,
        "user_id": user_id,
        "goal_prompt": goal_prompt,
        "goal_kind": goal_kind,
        "prereq_spec": {"required": [], "accelerator": [], "informational": []},
        "plan": [],
        "current_node_id": None,
        "history": [],
        "tick": 0,
        "tick_budget": tick_budget,
        "cards": [],
        "skills_requested": [],
        "learned_patterns": [],
        "status": "intake",
        "wait_reason": None,
        "wait_ref": None,
        "last_error": None,
    }
