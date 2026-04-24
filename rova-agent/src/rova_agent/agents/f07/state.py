"""
F07State — run-level typed context for the F-07 LinkedIn interview goal.

Distinct from the broader AgentState (workflows/state.py) which is the full
event-sourced domain state persisted across Inngest steps. F07State is
synthesised at the start of each tick from AgentState and holds a compact
snapshot of what the Agno Team needs for this tick.

Design:
- Immutable within a tick (agents read it via the stage prompt).
- Serialisable to JSON for inclusion in stage prompts.
- Rate and cost snapshots are taken at tick start; live checks are made per tool.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field


class RateBudgetSnapshot(BaseModel):
    connection_requests_today: int = 0
    dms_today: int = 0
    comments_today: int = 0
    connection_requests_limit: int = 20   # playbook §1 safe limit
    dms_limit: int = 50
    comments_limit: int = 20

    @property
    def connection_requests_remaining(self) -> int:
        return max(0, self.connection_requests_limit - self.connection_requests_today)

    @property
    def dms_remaining(self) -> int:
        return max(0, self.dms_limit - self.dms_today)

    @property
    def comments_remaining(self) -> int:
        return max(0, self.comments_limit - self.comments_today)


class CostBudgetSnapshot(BaseModel):
    usd_spent_today: float = 0.0
    usd_cap_today: float = 5.0          # overridden from settings at tick start
    usd_spent_run: float = 0.0
    usd_cap_run: float = 50.0


class PreflightResult(BaseModel):
    passed: bool
    checks: dict[str, bool] = Field(default_factory=dict)
    halt_reason: str | None = None


class F07State(BaseModel):
    """
    Run-level typed context threaded through the F-07 Agno Team.

    Populated by handlers.run_tick() before team.run() is called.
    Serialised into stage prompts so the Leader can read current state.
    """
    # Identity
    goal_id: UUID
    user_id: UUID
    run_id: UUID

    # Goal config
    target_role: str = "Software Engineer"
    target_companies: list[str] = Field(default_factory=list)
    platforms: list[str] = Field(default_factory=lambda: ["linkedin"])

    # Budget snapshots (live checks happen inside each tool)
    rate_budget_snapshot: RateBudgetSnapshot = Field(default_factory=RateBudgetSnapshot)
    cost_budget_snapshot: CostBudgetSnapshot = Field(default_factory=CostBudgetSnapshot)

    # Preflight verdict from this tick
    preflight: PreflightResult = Field(default_factory=lambda: PreflightResult(passed=False))

    # Work queue for this tick
    queued_action_ids: list[str] = Field(default_factory=list)
    pending_outcomes: list[str] = Field(default_factory=list)

    # Memory context (filled by leader's memory_read call)
    short_memory_summary: str = ""
    long_memory_snippets: list[str] = Field(default_factory=list)

    # Progress
    tick: int = 0
    prospects_found: int = 0
    connections_sent: int = 0
    dms_sent: int = 0
    interviews_booked: int = 0

    # Tick metadata
    tick_started_at: datetime | None = None

    def to_prompt_context(self) -> str:
        """Serialise key state fields for inclusion in a stage prompt."""
        import json
        return json.dumps(
            {
                "run_id": str(self.run_id),
                "user_id": str(self.user_id),
                "tick": self.tick,
                "target_role": self.target_role,
                "target_companies": self.target_companies,
                "rate_budget": {
                    "connections_remaining": self.rate_budget_snapshot.connection_requests_remaining,
                    "dms_remaining": self.rate_budget_snapshot.dms_remaining,
                    "comments_remaining": self.rate_budget_snapshot.comments_remaining,
                },
                "cost_budget": {
                    "usd_spent_today": self.cost_budget_snapshot.usd_spent_today,
                    "usd_cap_today": self.cost_budget_snapshot.usd_cap_today,
                },
                "prospects_found": self.prospects_found,
                "connections_sent": self.connections_sent,
                "dms_sent": self.dms_sent,
                "short_memory_summary": self.short_memory_summary,
                "long_memory_snippets": self.long_memory_snippets[:3],
            },
            default=str,
        )
