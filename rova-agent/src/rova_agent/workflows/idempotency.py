"""
Idempotency helpers for Inngest step functions.

Two mechanisms:
1. correlation_id — deterministic key "{run_id}:{step_name}:{attempt}" used to detect
   prior observations and gate external side-effects.
2. Compensating action log — before emitting an external write (platform DM/post/comment),
   we INSERT an intent row with status='intent'. After the API call succeeds we UPDATE to
   status='complete'. On retry, if intent row exists with status='complete', we skip the
   call and return the stored result.

Every step checks observation_exists(idem_key) at the top and short-circuits if true.
External write calls wrap in check_or_write_intent / mark_intent_complete.
"""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

import structlog

logger = structlog.get_logger(__name__)


# ── Correlation ID ────────────────────────────────────────────────────────


def make_correlation_id(run_id: str | UUID, step_name: str, attempt: int) -> str:
    """
    Build a deterministic idempotency key.

    Format: "{run_id}:{step_name}:{attempt}"

    This key is:
    - Written to agent_steps.idempotency_key before step work begins.
    - Written to agent_observations.idempotency_key when observations are stored.
    - Checked at the top of every step to short-circuit replays.
    """
    return f"{run_id}:{step_name}:{attempt}"


# ── Observation-based idempotency ─────────────────────────────────────────


async def observation_exists(idem_key: str) -> bool:
    """
    Return True if an agent_observations row with this idempotency_key already exists.
    Uses the module-level asyncpg pool from rova_agent.db.
    """
    from rova_agent.db import get_pool

    try:
        pool = await get_pool()
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT 1 FROM agent_observations WHERE idempotency_key = $1 LIMIT 1",
                idem_key,
            )
        return row is not None
    except Exception as exc:
        logger.warning("idempotency.check_failed", idem_key=idem_key, error=str(exc))
        # Fail open: if we can't check, don't short-circuit — let the step run
        return False


async def fetch_observation_result(idem_key: str) -> dict[str, Any] | None:
    """
    Fetch the stored result JSON for a completed observation, if it exists.
    Returns None if not found.
    """
    from rova_agent.db import get_pool

    try:
        pool = await get_pool()
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                "SELECT output_json FROM agent_observations WHERE idempotency_key = $1 LIMIT 1",
                idem_key,
            )
        if row is None:
            return None
        raw = row["output_json"]
        if isinstance(raw, str):
            return json.loads(raw)
        return dict(raw) if raw else None
    except Exception as exc:
        logger.warning("idempotency.fetch_failed", idem_key=idem_key, error=str(exc))
        return None


# ── Agent step lifecycle ──────────────────────────────────────────────────


async def record_step_started(
    run_id: str,
    step_name: str,
    idem_key: str,
    input_data: dict[str, Any] | None = None,
) -> str:
    """
    Insert an agent_steps row with status='started' before step work begins.
    Returns the step row id (UUID string).

    Idempotent: if a row with idem_key already exists, returns its id without insert.
    """
    from rova_agent.db import get_pool
    import uuid

    pool = await get_pool()
    async with pool.acquire() as conn:
        existing = await conn.fetchrow(
            "SELECT id FROM agent_steps WHERE idempotency_key = $1 LIMIT 1",
            idem_key,
        )
        if existing:
            return str(existing["id"])

        step_id = str(uuid.uuid4())
        await conn.execute(
            """
            INSERT INTO agent_steps
                (id, run_id, step_name, status, idempotency_key, input_json, started_at)
            VALUES
                ($1, $2::uuid, $3, 'started', $4, $5, $6)
            ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
            """,
            step_id,
            run_id,
            step_name,
            idem_key,
            json.dumps(input_data or {}),
            datetime.now(timezone.utc),
        )
    logger.info("step.started", run_id=run_id, step=step_name, idem_key=idem_key)
    return step_id


async def record_step_complete(
    step_id: str,
    idem_key: str,
    output_data: dict[str, Any] | None = None,
) -> None:
    """Update the agent_steps row to status='complete' with output JSON."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE agent_steps
            SET status = 'complete', output_json = $1, completed_at = $2
            WHERE id = $3
            """,
            json.dumps(output_data or {}),
            datetime.now(timezone.utc),
            step_id,
        )
    logger.info("step.complete", step_id=step_id, idem_key=idem_key)


async def record_step_failed(
    step_id: str,
    idem_key: str,
    error: str,
) -> None:
    """Update the agent_steps row to status='failed'."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE agent_steps
            SET status = 'failed', error_message = $1, completed_at = $2
            WHERE id = $3
            """,
            error,
            datetime.now(timezone.utc),
            step_id,
        )
    logger.warning("step.failed", step_id=step_id, idem_key=idem_key, error=error)


# ── Compensating action log ───────────────────────────────────────────────


async def check_or_write_intent(
    action_id: str,
    run_id: str,
    action_type: str,
    payload: dict[str, Any],
) -> dict[str, Any] | None:
    """
    Compensating-log write for external side-effects (platform adapter calls, P5+).

    Before making an external API call:
      result = await check_or_write_intent(action_id, run_id, "platform_send_dm", payload)
      if result is not None:
          return result  # Already completed — return prior result, skip API call

    After the API call succeeds:
      await mark_intent_complete(action_id, api_response)

    Stored in agent_steps with step_name='intent::<action_type>' for easy filtering.
    The action_id is stored as idempotency_key so deduplication is by action identity.
    """
    from rova_agent.db import get_pool

    intent_idem_key = f"intent::{action_id}"
    pool = await get_pool()

    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT status, output_json FROM agent_steps
            WHERE idempotency_key = $1 LIMIT 1
            """,
            intent_idem_key,
        )

        if row is not None:
            if row["status"] == "complete":
                # Already executed successfully — return stored result
                raw = row["output_json"]
                stored = json.loads(raw) if isinstance(raw, str) else (dict(raw) if raw else {})
                logger.info(
                    "compensating_log.hit",
                    action_id=action_id,
                    action_type=action_type,
                )
                return stored
            # Status is 'intent' (in-flight from a previous crashed attempt) — re-execute
            return None

        # No prior record — write intent
        import uuid

        step_id = str(uuid.uuid4())
        await conn.execute(
            """
            INSERT INTO agent_steps
                (id, run_id, step_name, status, idempotency_key, input_json, started_at)
            VALUES
                ($1, $2::uuid, $3, 'intent', $4, $5, $6)
            ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
            """,
            step_id,
            run_id,
            f"intent::{action_type}",
            intent_idem_key,
            json.dumps(payload),
            datetime.now(timezone.utc),
        )

    logger.info("compensating_log.intent_written", action_id=action_id, action_type=action_type)
    return None  # No prior result — caller should execute the action


async def mark_intent_complete(action_id: str, result: dict[str, Any]) -> None:
    """
    Mark a compensating-log intent as complete with the API response.
    Called immediately after a successful external call.
    """
    from rova_agent.db import get_pool

    intent_idem_key = f"intent::{action_id}"
    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE agent_steps
            SET status = 'complete', output_json = $1, completed_at = $2
            WHERE idempotency_key = $3
            """,
            json.dumps(result),
            datetime.now(timezone.utc),
            intent_idem_key,
        )
    logger.info("compensating_log.complete", action_id=action_id)


# ── Observation writer ────────────────────────────────────────────────────


async def write_observation(
    run_id: str,
    stage: str,
    idem_key: str,
    kind: str,  # "thought" | "action" | "outcome" | "halt"
    content: dict[str, Any],
    output_json: dict[str, Any] | None = None,
) -> str:
    """
    Insert an agent_observations row.

    Written in the same transaction context as the external action where possible.
    Returns the observation id.
    """
    from rova_agent.db import get_pool
    import uuid

    obs_id = str(uuid.uuid4())
    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO agent_observations
                (id, run_id, stage, kind, idempotency_key, content_json, output_json, observed_at)
            VALUES
                ($1, $2::uuid, $3, $4, $5, $6, $7, $8)
            ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
            """,
            obs_id,
            run_id,
            stage,
            kind,
            idem_key,
            json.dumps(content),
            json.dumps(output_json or {}),
            datetime.now(timezone.utc),
        )
    logger.info("observation.written", run_id=run_id, stage=stage, kind=kind, idem_key=idem_key)
    return obs_id
