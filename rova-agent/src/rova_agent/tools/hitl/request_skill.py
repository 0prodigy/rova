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

Returns:
  {skill_request_id: str, status: "pending"}
"""

from __future__ import annotations

import json
import time
import uuid
from datetime import datetime, timezone
from typing import Any, ClassVar, Literal

import structlog
from pydantic import BaseModel, Field

from rova_agent.tools.registry.base import ToolBase, ToolResult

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


class RequestSkillTool(ToolBase):
    """
    Insert a skill_requests row and emit the LOCKED rova/skill.request event.

    The event payload schema is frozen (T-P1v3-B5 contract).
    D-wave coding agents subscribe to rova/skill.request and consume the
    payload verbatim. Do NOT modify the data shape without planner approval.
    """

    name: ClassVar[str] = "request_skill"
    description: ClassVar[str] = (
        "Signal a capability gap: insert a skill_requests row and emit "
        "rova/skill.request. D-wave coding agent picks this up to auto-build "
        "the missing tool. Returns {skill_request_id, status: 'pending'}."
    )
    args_schema: ClassVar[type[BaseModel]] = RequestSkillArgs
    category: ClassVar[str] = "hitl"
    safe_class: ClassVar[Literal["read", "write", "side_effect"]] = "side_effect"
    sandbox_required: ClassVar[bool] = False
    auth_keys: ClassVar[list[str]] = []

    async def invoke(
        self,
        args: BaseModel,
        *,
        run_id: str,
        user_id: str,
        action_id: str,
    ) -> ToolResult:
        t0 = time.monotonic()
        assert isinstance(args, RequestSkillArgs)

        skill_request_id = str(uuid.uuid4())
        now = datetime.now(timezone.utc)
        proposed_sig_json = json.dumps(args.proposed_signature)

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
                    args.run_id,
                    args.user_id,
                    args.description,
                    proposed_sig_json,
                    now,
                )

        # Emit LOCKED Inngest event (B5 contract — D-wave consumes this verbatim)
        await _emit_skill_request(
            skill_request_id=skill_request_id,
            run_id=args.run_id,
            user_id=args.user_id,
            description=args.description,
            proposed_signature=args.proposed_signature,
            created_at=now,
        )

        logger.info(
            "request_skill.inserted",
            skill_request_id=skill_request_id,
            run_id=args.run_id,
            user_id=args.user_id,
        )

        elapsed = int((time.monotonic() - t0) * 1000)
        return ToolResult(
            ok=True,
            value={"skill_request_id": skill_request_id, "status": "pending"},
            elapsed_ms=elapsed,
        )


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
