"""
rova_agent.events — Single source of truth for Inngest event names and payload schemas.

Every outbound Inngest event emitted by Rova tools/workflows must use the
constants and Pydantic models defined here. Do NOT hardcode event names or
construct raw dicts for event payloads in tool modules.

Event name constants:
    RUN_QUESTION_PENDING    = "rova/run.question_pending"
    RUN_OUTCOME_RECORDED    = "rova/run.outcome_recorded"
    SKILL_REQUEST           = "rova/skill.request"

The SKILL_REQUEST payload schema is LOCKED (T-P1v3-B5 contract; D-wave
consumers depend on it byte-for-byte). Any change requires planner approval.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel, Field

# ── Event name constants ──────────────────────────────────────────────────────

RUN_QUESTION_PENDING: str = "rova/run.question_pending"
RUN_OUTCOME_RECORDED: str = "rova/run.outcome_recorded"
SKILL_REQUEST: str = "rova/skill.request"

# Run-control events (W1-T4). Operator-initiated state transitions.
RUN_RESUME_REQUESTED: str = "rova/run.resume.requested"
RUN_PAUSE_REQUESTED: str = "rova/run.pause.requested"
RUN_CANCEL_REQUESTED: str = "rova/run.cancel.requested"

# Legacy (pre-B5) event names — kept for backwards compat with queue.py
RUN_APPROVED: str = "rova/run.approved"
QUESTION_ASKED: str = "rova/question.asked"


# ── Payload models ────────────────────────────────────────────────────────────


class QuestionPendingData(BaseModel):
    """Data payload for rova/run.question_pending."""

    run_id: str
    question_id: str
    user_id: str


class OutcomeRecordedData(BaseModel):
    """Data payload for rova/run.outcome_recorded."""

    run_id: str
    observation_id: str
    node: str
    success: bool


class SkillRequestData(BaseModel):
    """
    LOCKED payload for rova/skill.request (T-P1v3-B5 contract).

    D-wave consumers depend on this schema byte-for-byte.
    Do NOT rename fields or change types without planner approval + ADR update.

    Schema::

        {
          "skill_request_id": "<uuid>",
          "run_id": "<uuid>",
          "user_id": "<uuid>",
          "description": "<text>",
          "proposed_signature": {
            "name": "<str>",
            "args": {...},
            "returns": "<jsonschema>"
          },
          "created_at": "<iso8601>"
        }
    """

    skill_request_id: str
    run_id: str
    user_id: str
    description: str
    proposed_signature: dict[str, Any]
    created_at: str  # ISO 8601


def make_question_pending_event(
    *,
    run_id: str,
    question_id: str,
    user_id: str,
) -> "inngest.Event":
    """Build an inngest.Event for rova/run.question_pending."""
    import inngest

    return inngest.Event(
        name=RUN_QUESTION_PENDING,
        data=QuestionPendingData(
            run_id=run_id,
            question_id=question_id,
            user_id=user_id,
        ).model_dump(),
    )


def make_outcome_recorded_event(
    *,
    run_id: str,
    observation_id: str,
    node: str,
    success: bool,
) -> "inngest.Event":
    """Build an inngest.Event for rova/run.outcome_recorded."""
    import inngest

    return inngest.Event(
        name=RUN_OUTCOME_RECORDED,
        data=OutcomeRecordedData(
            run_id=run_id,
            observation_id=observation_id,
            node=node,
            success=success,
        ).model_dump(),
    )


def make_skill_request_event(
    *,
    skill_request_id: str,
    run_id: str,
    user_id: str,
    description: str,
    proposed_signature: dict[str, Any],
    created_at: datetime | None = None,
) -> "inngest.Event":
    """
    Build an inngest.Event for rova/skill.request using the LOCKED payload schema.

    The data dict produced here is the canonical contract that D-wave consumers
    receive. Do NOT modify the field names or nesting structure.
    """
    import inngest

    ts = created_at or datetime.now(timezone.utc)
    payload = SkillRequestData(
        skill_request_id=skill_request_id,
        run_id=run_id,
        user_id=user_id,
        description=description,
        proposed_signature=proposed_signature,
        created_at=ts.isoformat(),
    )
    return inngest.Event(
        name=SKILL_REQUEST,
        data=payload.model_dump(),
    )
