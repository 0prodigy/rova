"""
rova_agent.tools.hitl.record_outcome — B5 registry-native record_outcome tool.

Distinct from the legacy rova_agent.tools.observations.record_outcome:
  - Subclasses ToolBase (registry-aware).
  - Writes to agent_observations using the actual schema from migration 006 +
    the extended columns dispatcher.py uses (stage, kind, idempotency_key,
    content_json, output_json, observed_at).
  - Emits rova/run.outcome_recorded via the inngest_client singleton.

Args schema (RecordOutcomeArgs):
  run_id:    Agent run UUID.
  node:      LangGraph node name (maps to node_id column, ≤200 chars).
  thought:   One-sentence agent thought (≤200 chars, PRINCIPLES.md §6).
  action:    What the agent did (stored in action jsonb as {"summary": ...}).
  outcome:   What happened (stored in outcome jsonb as {"summary": ..., "ok": ...}).
  success:   Whether the action succeeded.
  metadata:  Arbitrary extra data stored in content_json.

Returns:
  {observation_id: str}
"""

from __future__ import annotations

import json
import time
import uuid
from datetime import datetime, timezone
from typing import Any, ClassVar, Literal

import structlog
from pydantic import BaseModel, Field, field_validator

from rova_agent.tools.registry.base import ToolBase, ToolResult

logger = structlog.get_logger(__name__)


class RecordOutcomeArgs(BaseModel):
    """Validated arguments for record_outcome."""

    run_id: str = Field(..., description="Agent run UUID.")
    node: str = Field(..., description="LangGraph node name that produced this outcome.")
    thought: str = Field(
        ...,
        description="One-sentence agent thought. ≤200 chars (PRINCIPLES.md §6).",
    )
    action: str = Field(..., description="What the agent did (human-readable summary).")
    outcome: str = Field(..., description="What happened (human-readable summary).")
    success: bool = Field(..., description="True if the action succeeded.")
    metadata: dict[str, Any] = Field(
        default_factory=dict,
        description="Arbitrary extra data stored in content_json.",
    )

    @field_validator("thought")
    @classmethod
    def thought_length(cls, v: str) -> str:
        if len(v) > 200:
            raise ValueError(
                f"thought exceeds 200 chars (got {len(v)}). "
                "Per PRINCIPLES.md §6 — one terse sentence."
            )
        return v


class RecordOutcomeTool(ToolBase):
    """
    Write an agent_observations row and emit rova/run.outcome_recorded.

    Called after every external state change to satisfy PRINCIPLES.md §2:
    "every action that changes external state is logged before and after
    with outcome".
    """

    name: ClassVar[str] = "record_outcome"
    description: ClassVar[str] = (
        "Write an agent_observations row capturing thought/action/outcome. "
        "Emits rova/run.outcome_recorded. Call after every external state change."
    )
    args_schema: ClassVar[type[BaseModel]] = RecordOutcomeArgs
    category: ClassVar[str] = "hitl"
    safe_class: ClassVar[Literal["read", "write", "side_effect"]] = "write"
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
        assert isinstance(args, RecordOutcomeArgs)

        obs_id = str(uuid.uuid4())
        idempotency_key = f"record_outcome:{action_id}"
        now = datetime.now(timezone.utc)

        # action and outcome columns are JSONB in migration 006
        action_jsonb = json.dumps({"summary": args.action})
        outcome_jsonb = json.dumps({"summary": args.outcome, "ok": args.success})

        # content_json carries the caller's metadata + correlation ids
        content = {
            "node": args.node,
            "action_id": action_id,
            "metadata": args.metadata,
        }
        content_json = json.dumps(content)

        # output_json carries a slim result summary
        output_json = json.dumps({"ok": args.success, "node": args.node})

        from rova_agent.db import get_pool

        pool = await get_pool()

        # tick: derive next monotonic tick for this run
        async with pool.acquire() as conn:
            tick_val: int = await conn.fetchval(
                """
                SELECT COALESCE(MAX(tick), -1) + 1
                FROM agent_observations
                WHERE run_id = $1::uuid
                """,
                args.run_id,
            ) or 0

            async with conn.transaction():
                await conn.execute(
                    """
                    INSERT INTO agent_observations (
                        id, run_id, user_id, tick, node_id,
                        thought, action, outcome,
                        stage, kind, idempotency_key,
                        content_json, output_json, observed_at
                    )
                    VALUES (
                        $1, $2::uuid, $3::uuid, $4, $5,
                        $6, $7, $8,
                        $9, $10, $11,
                        $12, $13, $14
                    )
                    ON CONFLICT (idempotency_key)
                    WHERE idempotency_key IS NOT NULL
                    DO NOTHING
                    """,
                    obs_id,
                    args.run_id,
                    user_id,
                    tick_val,
                    args.node,                          # node_id
                    args.thought,                       # thought (≤200 chars)
                    action_jsonb,                       # action JSONB
                    outcome_jsonb,                      # outcome JSONB
                    "tool_dispatch",                    # stage
                    "outcome",                          # kind
                    idempotency_key,
                    content_json,
                    output_json,
                    now,
                )

        # Emit Inngest event (best-effort)
        await _emit_outcome_recorded(
            run_id=args.run_id,
            observation_id=obs_id,
            node=args.node,
            success=args.success,
        )

        logger.info(
            "record_outcome.written",
            obs_id=obs_id,
            run_id=args.run_id,
            node=args.node,
            success=args.success,
        )

        elapsed = int((time.monotonic() - t0) * 1000)
        return ToolResult(
            ok=True,
            value={"observation_id": obs_id},
            elapsed_ms=elapsed,
        )


async def _emit_outcome_recorded(
    *, run_id: str, observation_id: str, node: str, success: bool
) -> None:
    """Emit rova/run.outcome_recorded via the Inngest SDK client (best-effort)."""
    try:
        from rova_agent.inngest_client import get_client
        from rova_agent.events import make_outcome_recorded_event

        client = get_client()
        event = make_outcome_recorded_event(
            run_id=run_id,
            observation_id=observation_id,
            node=node,
            success=success,
        )
        await client.send(event)
        logger.info(
            "record_outcome.inngest_emitted",
            event="rova/run.outcome_recorded",
            observation_id=observation_id,
        )
    except Exception as exc:
        logger.warning(
            "record_outcome.inngest_failed",
            error=str(exc),
            observation_id=observation_id,
        )
