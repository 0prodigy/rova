"""
Pydantic models for all tool inputs and outputs (Brief 22).

All models are strict so unexpected fields cause validation errors
rather than silent drops. Agno serialises return types via model_dump().
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, HttpUrl


# ── Search ────────────────────────────────────────────────────────────────


class RecruiterFilters(BaseModel):
    """Filters for search_recruiters."""

    company_size: str | None = Field(
        default=None,
        description="Company size band, e.g. '50-200', '1000+'",
    )
    seniority: str | None = Field(
        default=None,
        description="Seniority level, e.g. 'senior', 'director', 'vp'",
    )
    industry: str | None = Field(
        default=None,
        description="Industry vertical, e.g. 'fintech', 'saas', 'healthcare'",
    )


class RecruiterCandidate(BaseModel):
    """A recruiter returned from search_recruiters."""

    name: str
    url: str
    headline: str
    mutual_connections_estimate: int = Field(default=0, ge=0)
    recent_activity_timestamp: datetime | None = None
    signal_score: float = Field(
        default=0.0,
        ge=0.0,
        le=1.0,
        description="Composite relevance score [0, 1]",
    )


class RecruiterProfile(BaseModel):
    """Detailed profile returned from fetch_recruiter_profile."""

    url: str
    headline: str
    about: str
    recent_posts: list[str] = Field(default_factory=list, max_length=5)
    posted_role_recently: bool = False
    scraped_at: datetime = Field(default_factory=datetime.utcnow)


# ── Drafting ─────────────────────────────────────────────────────────────


class UserContext(BaseModel):
    """Caller-supplied context about the Rova user."""

    user_id: str
    name: str
    headline: str
    goal_description: str
    voice_notes: str | None = None


class ConnectionNote(BaseModel):
    """Output of draft_connection_note."""

    text: str = Field(..., max_length=280)
    tone: str
    rationale: str
    char_count: int


class DmDraft(BaseModel):
    """Output of draft_dm_sequence."""

    stage: Literal["day1", "day4", "day8", "day14"]
    text: str
    tone: str
    rationale: str
    suggested_send_time: str | None = None


class ContentPost(BaseModel):
    """Output of draft_content_post."""

    content: str
    hashtags: list[str] = Field(default_factory=list)
    suggested_publish_time: str | None = None
    predicted_reach_range: str | None = Field(
        default=None,
        description="e.g. '500–2,000 impressions'",
    )


# ── Approval queue ────────────────────────────────────────────────────────


class ApprovalQueueRow(BaseModel):
    """Row inserted / returned by queue_for_approval."""

    id: str
    user_id: str
    run_id: str | None
    kind: str
    payload: dict[str, Any]
    predicted_impact: str | None
    status: Literal["pending", "auto_approved", "approved", "rejected"] = "pending"
    created_at: datetime = Field(default_factory=datetime.utcnow)


class DeeplinkEnvelope(BaseModel):
    """
    Returned by send_via_linkedin for cold connection / cold DM.
    Per ADR-007: agent does NOT claim it sent; user follows the deeplink.
    """

    deeplink: str
    instructions: str
    queue_id: str
    platform_action: str


class SendResult(BaseModel):
    """Returned by send_via_linkedin for 1st-degree DMs (actually sent)."""

    queue_id: str
    platform_message_id: str | None = None
    status: Literal["sent", "deeplink_required"]
    envelope: DeeplinkEnvelope | None = None


# ── Observations ──────────────────────────────────────────────────────────


class ObservationRow(BaseModel):
    """Row written by record_outcome."""

    id: str
    action_id: str
    user_id: str
    outcome_kind: str
    metrics: dict[str, Any]
    created_at: datetime = Field(default_factory=datetime.utcnow)


# ── Memory ────────────────────────────────────────────────────────────────


class MemoryFragment(BaseModel):
    """One result from memory_read."""

    id: str
    kind: str
    content: str
    attribution: str
    similarity: float = Field(ge=0.0, le=1.0)
    created_at: datetime


class MemoryWriteResult(BaseModel):
    """Returned by memory_write."""

    id: str
    user_id: str
    kind: str
    content: str
    embedding_model: str
    created_at: datetime = Field(default_factory=datetime.utcnow)


# ── Budgets / rate limits ─────────────────────────────────────────────────


class BudgetCheckResult(BaseModel):
    """Returned by cost_budget_check."""

    allowed: bool
    remaining_usd: float
    spent_usd: float
    tier_cap_usd: float
    reason_if_blocked: str | None = None


class RateLimitCheckResult(BaseModel):
    """Returned by rate_limit_check."""

    allowed: bool
    wait_seconds: int = 0
    daily_used: int
    daily_cap: int
    reason: str | None = None


# ── Guardrails ────────────────────────────────────────────────────────────


class GuardrailVerdict(BaseModel):
    """Returned by guard_output."""

    passed: bool
    violation: str | None = None
    score: float = Field(
        default=0.0,
        ge=0.0,
        le=1.0,
        description="Toxicity score; 0 = clean, 1 = toxic",
    )
    sanitized_text: str | None = Field(
        default=None,
        description="Brief 28 may return a cleaned version; None until then",
    )
