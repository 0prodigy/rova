"""
Tool: record_outcome

Writes one agent_observations row capturing the outcome of an agent action.
Written in the same asyncpg transaction as any associated side-effects where
the caller passes a connection; otherwise opens its own connection.

Per PRINCIPLES.md: "every action that changes external state is logged
before and after with outcome" — this is the 'after' log.
"""

from __future__ import annotations

import json
import uuid
from typing import Any

import structlog

from rova_agent.tools.common import TOOL_HOOKS, assert_user_id
from rova_agent.tools.types import ObservationRow

try:
    from agno.tools import tool  # type: ignore[import-untyped]
except ImportError:
    def tool(**_kw):  # type: ignore[misc]
        def _decorator(fn):
            return fn
        return _decorator

logger = structlog.get_logger(__name__)


@tool(
    name="record_outcome",
    description=(
        "Write an agent_observations row capturing the outcome of a completed action. "
        "Call this after every external state change (send, post, follow, etc.)."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def record_outcome(
    user_id: str,
    action_id: str,
    outcome_kind: str,
    metrics: dict[str, Any] | None = None,
) -> ObservationRow:
    """Record the outcome of an agent action.

    Args:
        user_id: Rova user id (must match session user_id).
        action_id: ID of the action this outcome refers to (e.g. approval_queue.id).
        outcome_kind: e.g. 'connection_accepted', 'dm_replied', 'post_published', 'no_response'.
        metrics: Arbitrary outcome metrics dict (e.g. {'reply_latency_hours': 4}).

    Returns:
        ObservationRow with the written row data.
    """
    assert_user_id("record_outcome", user_id)

    from rova_agent.db import get_pool
    pool = await get_pool()

    obs_id = str(uuid.uuid4())
    metrics_dict = metrics or {}

    async with pool.acquire() as conn:
        async with conn.transaction():
            await conn.execute(
                """
                INSERT INTO agent_observations
                    (id, action_id, user_id, outcome_kind, metrics, ok, created_at)
                VALUES
                    ($1, $2, $3, $4, $5::jsonb, true, now())
                ON CONFLICT (id) DO NOTHING
                """,
                obs_id,
                action_id,
                user_id,
                outcome_kind,
                json.dumps(metrics_dict),
            )

    logger.info(
        "record_outcome.written",
        obs_id=obs_id,
        action_id=action_id,
        outcome_kind=outcome_kind,
        user_id=user_id,
    )

    return ObservationRow(
        id=obs_id,
        action_id=action_id,
        user_id=user_id,
        outcome_kind=outcome_kind,
        metrics=metrics_dict,
    )
