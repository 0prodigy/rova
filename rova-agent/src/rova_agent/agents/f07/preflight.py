"""
F-07 Preflight checker — deterministic prerequisite gate (no LLM).

Checks (per 11-agent-runtime.md §2 + decision-updates §1):
1. LinkedIn account connected in social_accounts.
2. User profile has a Zernio API key (needed for warm-up sends).
3. Cost budget not exceeded (daily cap).
4. Rate-limit budget has headroom (at least 1 connection/day left).
5. Long-term memory warm (agent_memory_long has ≥1 row for this user).
   If cold, we proceed but note it — drafter will get no personalisation.

On failure: writes an agent_observations row with halt reason and returns
PreflightVerdict(passed=False, halt_reason=...).

Callers (handlers.py) are responsible for setting run status to PAUSED and
emitting a rova/run.halted event so the UI shows an action card.
"""

from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timezone
from typing import Any

import structlog

from rova_agent.agents.f07.state import F07State, PreflightResult

logger = structlog.get_logger(__name__)


class PreflightVerdict(PreflightResult):
    """Extended preflight result with observability metadata."""
    observation_id: str | None = None
    checked_at: datetime | None = None


async def run_preflight(
    state: F07State,
    *,
    db_pool: Any | None = None,
) -> PreflightVerdict:
    """
    Run F-07 preflight checks deterministically.

    Args:
        state: Current F07State for this tick.
        db_pool: asyncpg connection pool. If None, fetched from rova_agent.db.

    Returns:
        PreflightVerdict with passed=True if all critical checks pass.
    """
    if db_pool is None:
        from rova_agent.db import get_pool
        db_pool = await get_pool()

    checks: dict[str, bool] = {}
    halt_reason: str | None = None
    warnings: list[str] = []

    run_id = str(state.run_id)
    user_id = str(state.user_id)

    # ── 1. LinkedIn account connected ────────────────────────────────────────
    async with db_pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT id FROM social_accounts
            WHERE user_id = $1 AND platform = 'linkedin'
            LIMIT 1
            """,
            user_id,
        )
    checks["linkedin_connected"] = row is not None
    if not checks["linkedin_connected"]:
        halt_reason = (
            "No LinkedIn account connected. "
            "Go to Settings → Accounts to connect your LinkedIn."
        )

    # ── 2. Zernio API key present (warning only in dev) ────────────────────
    if halt_reason is None:
        async with db_pool.acquire() as conn:
            profile_row = await conn.fetchrow(
                "SELECT zernio_api_key FROM profiles WHERE id = $1",
                user_id,
            )
        has_zernio_key = bool(
            profile_row and profile_row.get("zernio_api_key")
        )
        checks["zernio_key_present"] = has_zernio_key
        if not has_zernio_key:
            import os
            if os.environ.get("ENV") == "development":
                logger.warning("preflight.zernio_key_missing", user_id=user_id)
            else:
                halt_reason = (
                    "No Zernio API key found. "
                    "Go to Settings to add your Zernio key so the agent can send warm-up actions."
                )

    # ── 3. Cost budget headroom ──────────────────────────────────────────────
    if halt_reason is None:
        snap = state.cost_budget_snapshot
        within_daily = snap.usd_spent_today < snap.usd_cap_today
        within_run = snap.usd_spent_run < snap.usd_cap_run
        checks["cost_budget_ok"] = within_daily and within_run
        if not checks["cost_budget_ok"]:
            cap = snap.usd_cap_today if not within_daily else snap.usd_cap_run
            spent = snap.usd_spent_today if not within_daily else snap.usd_spent_run
            period = "daily" if not within_daily else "run"
            halt_reason = (
                f"Cost cap exceeded: ${spent:.2f} / ${cap:.2f} ({period}). "
                "Upgrade your plan or wait for the daily reset."
            )

    # ── 4. Rate-limit headroom ───────────────────────────────────────────────
    if halt_reason is None:
        rate = state.rate_budget_snapshot
        # Need at least 1 connection slot to do anything useful
        checks["rate_budget_ok"] = rate.connection_requests_remaining > 0
        if not checks["rate_budget_ok"]:
            halt_reason = (
                f"LinkedIn daily connection limit reached "
                f"({rate.connection_requests_today}/{rate.connection_requests_limit}). "
                "The agent will resume tomorrow."
            )

    # ── 5. Memory warm check (non-blocking warning) ──────────────────────────
    if halt_reason is None:
        try:
            async with db_pool.acquire() as conn:
                mem_row = await conn.fetchrow(
                    """
                    SELECT COUNT(*) AS cnt FROM agent_memory_long
                    WHERE user_id = $1 AND deleted_at IS NULL
                    LIMIT 1
                    """,
                    user_id,
                )
            memory_warm = bool(mem_row and mem_row["cnt"] > 0)
        except Exception as exc:
            logger.warning("preflight.memory_check_failed", error=str(exc))
            memory_warm = False

        checks["memory_warm"] = memory_warm
        if not memory_warm:
            warnings.append(
                "Long-term memory is empty for this user. "
                "Drafter will proceed without personalisation context."
            )

    passed = halt_reason is None

    # ── Write agent_observations row ─────────────────────────────────────────
    obs_id: str | None = None
    try:
        obs_id = str(uuid.uuid4())
        import json
        async with db_pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO agent_observations
                    (id, run_id, stage, kind, idempotency_key, content_json, output_json, observed_at)
                VALUES ($1, $2::uuid, 'preflight', $3, $4, $5, $6, $7)
                ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
                """,
                obs_id,
                run_id,
                "thought",
                f"{run_id}:preflight:{state.tick}",
                json.dumps({"checks": checks, "warnings": warnings, "halt_reason": halt_reason}),
                json.dumps({"passed": passed}),
                datetime.now(timezone.utc),
            )
    except Exception as exc:
        logger.warning("preflight.observation_write_failed", error=str(exc))

    verdict = PreflightVerdict(
        passed=passed,
        checks=checks,
        halt_reason=halt_reason,
        observation_id=obs_id,
        checked_at=datetime.now(timezone.utc),
    )

    log = logger.bind(run_id=run_id, tick=state.tick)
    if passed:
        log.info("preflight.passed", checks=checks, warnings=warnings)
    else:
        log.warning("preflight.failed", halt_reason=halt_reason, checks=checks)

    return verdict
