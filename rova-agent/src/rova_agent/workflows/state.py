"""
Typed Pydantic models for Inngest event payloads and step inputs/outputs.

These are the FROZEN interface contracts for brief 27. All downstream briefs
(24, 25, 26, 28, 32) must conform to the types defined here.

Event payload contracts are also documented in:
  agent-workspace/02-outputs/27/event-contracts.md
"""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field


# ── Goal type constants ───────────────────────────────────────────────────
# Known goal types that have expert prompt templates.
# Arbitrary string values are also accepted by AgentState.goal for
# user_defined goals — the generic engine handles them with _default.md.

# Legacy F-07 / F-08 agent goal type identifiers (agent_goal_type enum in DB)
GOAL_TYPE_F07 = "f07_linkedin_interview"
GOAL_TYPE_F08 = "f08_instagram_collab"

# Content / social goal types (agent_goal_type enum extended via migration 018)
GOAL_TYPE_GROW_FOLLOWERS = "grow_followers"
GOAL_TYPE_INCREASE_ENGAGEMENT = "increase_engagement"
GOAL_TYPE_BUILD_AUTHORITY = "build_authority"
GOAL_TYPE_DRIVE_TRAFFIC = "drive_traffic"
GOAL_TYPE_GENERATE_LEADS = "generate_leads"
GOAL_TYPE_BRAND_AWARENESS = "brand_awareness"
GOAL_TYPE_GET_INTERVIEWS = "get_interviews"
GOAL_TYPE_LAND_COLLABS = "land_collabs"
GOAL_TYPE_USER_DEFINED = "user_defined"

# Set of all known goal types (used by the generic engine for prompt routing)
KNOWN_GOAL_TYPES: frozenset[str] = frozenset(
    {
        GOAL_TYPE_F07,
        GOAL_TYPE_F08,
        GOAL_TYPE_GROW_FOLLOWERS,
        GOAL_TYPE_INCREASE_ENGAGEMENT,
        GOAL_TYPE_BUILD_AUTHORITY,
        GOAL_TYPE_DRIVE_TRAFFIC,
        GOAL_TYPE_GENERATE_LEADS,
        GOAL_TYPE_BRAND_AWARENESS,
        GOAL_TYPE_GET_INTERVIEWS,
        GOAL_TYPE_LAND_COLLABS,
        GOAL_TYPE_USER_DEFINED,
    }
)

# Outreach-based goal types: discover prospects + draft messages
OUTREACH_GOAL_TYPES: frozenset[str] = frozenset(
    {GOAL_TYPE_F07, GOAL_TYPE_GET_INTERVIEWS, GOAL_TYPE_F08, GOAL_TYPE_LAND_COLLABS, GOAL_TYPE_GENERATE_LEADS}
)

# Content-based goal types: generate + schedule posts
CONTENT_GOAL_TYPES: frozenset[str] = frozenset(
    {
        GOAL_TYPE_GROW_FOLLOWERS,
        GOAL_TYPE_INCREASE_ENGAGEMENT,
        GOAL_TYPE_BUILD_AUTHORITY,
        GOAL_TYPE_DRIVE_TRAFFIC,
        GOAL_TYPE_BRAND_AWARENESS,
    }
)


class GoalType(str, Enum):
    """
    Legacy enum kept for backwards compatibility with F-07/F-08 workflows
    and DB enum `agent_goal_type`. New code should use the GOAL_TYPE_* constants
    and treat AgentState.goal as a plain string.
    """
    F07_LINKEDIN_INTERVIEW = GOAL_TYPE_F07
    F08_INSTAGRAM_COLLAB = GOAL_TYPE_F08


class RunStatus(str, Enum):
    # Canonical post-pivot run-state set; mirrors agent_run_status in
    # supabase/migrations/20260501000000_001_baseline.sql §4.2.
    QUEUED = "queued"
    INTAKE = "intake"
    PLANNING = "planning"
    RUNNING = "running"
    AWAITING_TOOL = "awaiting_tool"
    AWAITING_HUMAN = "awaiting_human"
    BLOCKED = "blocked"
    PAUSED = "paused"
    DONE = "done"
    FAILED = "failed"
    CANCELLED = "cancelled"


class StepStatus(str, Enum):
    STARTED = "started"
    COMPLETE = "complete"
    FAILED = "failed"
    SKIPPED = "skipped"  # idempotency short-circuit


class ApprovalStatus(str, Enum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    TIMEOUT = "timeout"
    AUTO_APPROVED = "auto_approved"


# ── Core domain models ────────────────────────────────────────────────────


class AccountRef(BaseModel):
    account_id: str
    platform: str
    username: str
    # T-P0: platform-specific account_id. P5 adapter_account_id replaces (ADR-021).
    adapter_account_id: str | None = None


class Prospect(BaseModel):
    prospect_id: str
    platform: str  # "linkedin" | "instagram"
    name: str
    handle: str
    profile_url: str
    relevance_score: float = 0.0
    discovered_at: datetime | None = None
    notes: str | None = None


class OutreachStep(BaseModel):
    step_id: str
    prospect_id: str
    action_type: str  # "like" | "comment" | "connect" | "dm" | "follow"
    content: str | None = None  # draft text for comment/note/dm
    scheduled_day: int = 0  # relative day offset from run start
    status: str = "pending"


class ActionRef(BaseModel):
    action_id: str
    queue_item_id: str | None = None
    prospect_id: str
    action_type: str
    content: str | None = None
    predicted_impact: float = 0.0
    approval_status: ApprovalStatus = ApprovalStatus.PENDING


class SentAction(BaseModel):
    action_id: str
    sent_at: datetime
    platform_response: dict[str, Any] = Field(default_factory=dict)
    outcome: str | None = None  # filled by outcome_ingest step


class MemoryItem(BaseModel):
    memory_id: str
    kind: str  # "outcome" | "lesson" | "correction" | "preference"
    content: str
    relevance: float = 0.0
    created_at: datetime | None = None


# ── AgentState — our domain row (NOT Agno session) ────────────────────────


class AgentState(BaseModel):
    """
    One Postgres row per run, keyed by run_id.
    Persisted in agent_runs; loaded at the start of every Inngest step.
    Agno's own session state (message history) is stored separately in
    agno_sessions schema under session_id = str(run_id).

    `goal` is a plain string so the generic engine can handle arbitrary
    user-defined goal types. The GOAL_TYPE_* constants above enumerate
    the known values; the DB `agent_goal_type` enum accepts them via migration.
    """

    # Identity
    run_id: UUID
    user_id: UUID
    goal: str  # any GOAL_TYPE_* constant or a user-defined string
    params: dict[str, Any] = Field(default_factory=dict)

    # Connected accounts snapshot (set during prerequisites_check)
    accounts: dict[str, AccountRef] = Field(default_factory=dict)

    # Work state
    prospects: list[Prospect] = Field(default_factory=list)
    sequences: list[OutreachStep] = Field(default_factory=list)
    pending_actions: list[ActionRef] = Field(default_factory=list)
    sent_actions: list[SentAction] = Field(default_factory=list)
    generated_posts: list[dict[str, Any]] = Field(default_factory=list)

    # Memory (ephemeral each step — populated from DB on rehydrate)
    short_memory: list[MemoryItem] = Field(default_factory=list)
    long_memory: list[MemoryItem] = Field(default_factory=list)

    # Cost + guardrail counters
    tokens_used: int = 0
    usd_spent: float = 0.0
    guardrail_violations: int = 0

    # Iteration control
    tick: int = 0
    last_node: str | None = None
    next_wake_at: datetime | None = None
    status: RunStatus = RunStatus.RUNNING

    # Hard cap counters (§12 of agent-runtime.md)
    run_started_at: datetime | None = None
    prospects_total: int = 0

    # User steering
    directives: list[str] = Field(
        default_factory=list,
        description="Mid-run instructions posted by the user, consumed at the next tick.",
    )

    # Human-readable status written by the agent at end of each tick
    status_summary: str = Field(
        default="",
        description="One-paragraph summary of what the agent did this tick, shown in the UI.",
    )


# ── Inngest event payload schemas ─────────────────────────────────────────
# These are the CANONICAL event payload shapes.
# Next.js routes must send exactly this JSON; rova-agent reads exactly this.
# See agent-workspace/02-outputs/27/event-contracts.md for the prose contract.


class GoalActivatedData(BaseModel):
    """rova/goal.activated — emitted by POST /api/goals/activate"""

    run_id: str = Field(..., description="UUID v4 string, pre-assigned by Next.js")
    user_id: str
    goal: str  # any GOAL_TYPE_* constant or user-defined string
    params: dict[str, Any] = Field(default_factory=dict)


class GoalTickData(BaseModel):
    """rova/goal.tick — emitted by daily cron per active run"""

    run_id: str
    user_id: str
    goal: str  # any GOAL_TYPE_* constant or user-defined string
    tick: int


class GoalWeeklyReportData(BaseModel):
    """rova/goal.weekly_report — emitted by weekly cron"""

    user_id: str
    run_ids: list[str] = Field(default_factory=list)


class ApprovalDecidedData(BaseModel):
    """rova/approval.decided — emitted by Next.js /api/agent/approvals/[id]/approve|reject"""

    queue_id: str = Field(..., description="approval_queue.id")
    run_id: str
    decision: Literal["approved", "rejected"]
    decided_by: str  # "user" | "auto"
    reason: str | None = None


class RunResumeRequestedData(BaseModel):
    """rova/run.resume.requested — operator clicked Force Resume (W1-T4)."""

    run_id: str
    user_id: str
    reason: str | None = None


class RunPauseRequestedData(BaseModel):
    """rova/run.pause.requested — operator clicked Pause (W1-T4)."""

    run_id: str
    user_id: str
    reason: str | None = None


class RunCancelRequestedData(BaseModel):
    """rova/run.cancel.requested — operator clicked Cancel (W1-T4)."""

    run_id: str
    user_id: str
    reason: str | None = None


class OutcomeObservedData(BaseModel):
    """rova/outcome.observed — emitted by platform webhooks or analytics polling (P5+)"""

    run_id: str
    action_id: str
    outcome_type: str  # "delivered" | "replied" | "accepted" | "liked" | "followed_back"
    platform_data: dict[str, Any] = Field(default_factory=dict)
    observed_at: datetime | None = None


# ── Step input/output models ──────────────────────────────────────────────


class RehydrateOutput(BaseModel):
    state: AgentState
    run_id: str
    stage: str
    attempt: int
    idem_key: str  # "{run_id}:{stage}:{attempt}"


class PreflightOutput(BaseModel):
    passed: bool
    checks: dict[str, bool] = Field(default_factory=dict)  # check_name -> passed
    halt_reason: str | None = None


class PlanTacticsOutput(BaseModel):
    sequences: list[OutreachStep]
    plan_summary: str


class DiscoveryOutput(BaseModel):
    prospects: list[Prospect]
    queries_run: int
    sources: list[str]


class DraftAssetsOutput(BaseModel):
    actions: list[ActionRef]
    guardrail_passes: int
    guardrail_failures: int


class EnqueueOutput(BaseModel):
    queue_ids: list[str]
    notification_sent: bool


class ExecuteActionOutput(BaseModel):
    sent_actions: list[SentAction]
    deeplinks: list[dict[str, Any]]  # F-07 cold first-touch: deeplink instead of send


class RecordOutcomeOutput(BaseModel):
    outcomes_recorded: int
    poll_scheduled: bool


class LearnOutput(BaseModel):
    lessons_written: int
    memory_ids: list[str]
