"""
rova_agent.tools.hitl.request_skill — B5 self-PR loop: request a new tool/skill.

When the agent determines a capability gap, it calls request_skill to insert
a row into skill_requests and emit rova/skill.request. The D-wave coding agent
consumes this event to auto-generate the tool implementation.

LOCKED PAYLOAD CONTRACT (T-P1v3-B5; D-wave consumers depend on this):

    {
      "event_name": "rova/skill.request",
      "data": {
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
    }

Args schema (RequestSkillArgs):
  run_id:               Agent run UUID.
  user_id:              Rova user UUID.
  description:          Natural-language description of the missing capability.
  proposed_signature:   Dict with at minimum {"name": str, "args": {...}, "returns": ...}.

Returns a dict::

    {"skill_request_id": str, "status": "pending"}

On failure returns a dict::

    {"error": str}
"""

from __future__ import annotations

import json
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

logger = structlog.get_logger(__name__)


class RequestSkillArgs(BaseModel):
    """Validated arguments for request_skill."""

    run_id: str = Field(..., description="Agent run UUID.")
    user_id: str = Field(..., description="Rova user UUID.")
    description: str = Field(
        ...,
        description="Natural-language description of the missing capability.",
    )
    proposed_signature: dict[str, Any] = Field(
        ...,
        description=(
            "Proposed tool signature. Must contain at minimum: "
            '{"name": "<str>", "args": {...}, "returns": <jsonschema>}.'
        ),
    )


class RequestSkillTool(BaseTool):
    """
    Insert a skill_requests row and emit the LOCKED rova/skill.request event.

    The event payload schema is frozen (T-P1v3-B5 contract).
    D-wave coding agents subscribe to rova/skill.request and consume the
    payload verbatim. Do NOT modify the data shape without planner approval.
    """

    name: str = "request_skill"
    description: str = (
        "Signal a capability gap: insert a skill_requests row and emit "
        "rova/skill.request. D-wave coding agent picks this up to auto-build "
        "the missing tool. Returns {skill_request_id, status: 'pending'}."
    )
    args_schema: Type[BaseModel] = RequestSkillArgs

    # Registry metadata (kept for DB sidecar / routes/tools.py)
    category: str = "hitl"
    sandbox_required: bool = False

    def _run(self, *args, **kwargs):
        raise NotImplementedError("RequestSkillTool is async-only; use ainvoke.")

    async def _arun(
        self,
        run_id: str,
        user_id: str,
        description: str,
        proposed_signature: dict[str, Any],
        **kwargs,
    ) -> dict:
        t0 = time.monotonic()

        skill_request_id = str(uuid.uuid4())
        now = datetime.now(timezone.utc)
        proposed_sig_json = json.dumps(proposed_signature)

        from rova_agent.db import get_pool

        pool = await get_pool()

        async with pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute(
                    """
                    INSERT INTO skill_requests
                        (id, run_id, user_id, description,
                         proposed_signature, status, created_at)
                    VALUES
                        ($1::uuid, $2::uuid, $3::uuid, $4,
                         $5::jsonb, 'pending', $6)
                    ON CONFLICT (id) DO NOTHING
                    """,
                    skill_request_id,
                    run_id,
                    user_id,
                    description,
                    proposed_sig_json,
                    now,
                )

        # Emit LOCKED Inngest event (B5 contract — D-wave consumes this verbatim)
        await _emit_skill_request(
            skill_request_id=skill_request_id,
            run_id=run_id,
            user_id=user_id,
            description=description,
            proposed_signature=proposed_signature,
            created_at=now,
        )

        logger.info(
            "request_skill.inserted",
            skill_request_id=skill_request_id,
            run_id=run_id,
            user_id=user_id,
        )

        return {"skill_request_id": skill_request_id, "status": "pending"}


async def _emit_skill_request(
    *,
    skill_request_id: str,
    run_id: str,
    user_id: str,
    description: str,
    proposed_signature: dict[str, Any],
    created_at: datetime,
) -> None:
    """
    Emit rova/skill.request via Inngest SDK.

    The event data MUST exactly match the locked contract (T-P1v3-B5):
        skill_request_id, run_id, user_id, description,
        proposed_signature, created_at (ISO 8601)
    """
    try:
        from rova_agent.inngest_client import get_client
        from rova_agent.events import make_skill_request_event

        client = get_client()
        event = make_skill_request_event(
            skill_request_id=skill_request_id,
            run_id=run_id,
            user_id=user_id,
            description=description,
            proposed_signature=proposed_signature,
            created_at=created_at,
        )
        await client.send(event)
        logger.info(
            "request_skill.inngest_emitted",
            event="rova/skill.request",
            skill_request_id=skill_request_id,
        )
    except Exception as exc:
        logger.warning(
            "request_skill.inngest_failed",
            error=str(exc),
            skill_request_id=skill_request_id,
        )
