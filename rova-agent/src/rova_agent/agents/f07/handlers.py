"""
F-07 event handlers — dispatcher between Inngest events and the Agno Team.

Two entry points:

  run_tick(user_id, goal_id, run_id)
      Called from Inngest step functions that handle the main tick stages:
        - plan_tactics (strategy_plan stage)
        - discovery (discover_prospects stage)
        - draft_assets (draft_warmup_actions / draft_connection_notes stages)
        - learn (learn stage)

      Sequence per call:
        1. Load AgentState from agent_runs table.
        2. Synthesise F07State (budget snapshots, tick metadata).
        3. Run preflight — halt early if checks fail.
        4. Build Agno Team (rehydrates from PostgresStorage via session_id=run_id).
        5. team.run(stage_prompt) — Agno handles LLM + tools.
        6. Write agent_observations row with result.
        7. Return TickResult.

  handle_approval(user_id, run_id, queue_id, decision)
      Called from Inngest process_approval function.
      Builds team and invokes Actor only via a targeted prompt.

Per 11-agent-runtime.md §4 (canonical rehydrate→decide→act→persist→yield):
- Idempotency short-circuit before team.run() (observation_exists check).
- OTel span wraps team.run().
- Langfuse trace: Agno's openlit bridge records the LLM calls automatically.
"""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

import structlog

from rova_agent.agents.f07.state import (
    F07State,
    CostBudgetSnapshot,
    RateBudgetSnapshot,
    PreflightResult,
)
from rova_agent.agents.f07.preflight import run_preflight

# ---------------------------------------------------------------------------
# Module-level wrapper functions (patchable in tests via unittest.mock.patch)
# ---------------------------------------------------------------------------
# Each wraps a deferred import so that:
#   1. The module can load without the DB being available (tests inject mocks).
#   2. Tests can patch individual symbols on this module namespace.
async def get_pool():
    from rova_agent.db import get_pool as _get_pool
    return await _get_pool()


async def load_agent_state(run_id: str):
    from rova_agent.workflows.goal_loop import load_agent_state as _load
    return await _load(run_id)


def make_correlation_id(run_id: str, stage: str, attempt: int) -> str:
    from rova_agent.workflows.idempotency import make_correlation_id as _make
    return _make(run_id, stage, attempt)


async def observation_exists(idem_key: str) -> bool:
    from rova_agent.workflows.idempotency import observation_exists as _exists
    return await _exists(idem_key)


async def fetch_observation_result(idem_key: str):
    from rova_agent.workflows.idempotency import fetch_observation_result as _fetch
    return await _fetch(idem_key)


async def write_observation(**kwargs):
    from rova_agent.workflows.idempotency import write_observation as _write
    return await _write(**kwargs)


async def record_step_started(run_id: str, stage: str, idem_key: str):
    from rova_agent.workflows.idempotency import record_step_started as _started
    return await _started(run_id, stage, idem_key)


async def record_step_complete(step_id: str, idem_key: str, result: dict):
    from rova_agent.workflows.idempotency import record_step_complete as _complete
    return await _complete(step_id, idem_key, result)


def build_f07_team(user_id, run_id, *, storage=None, tools_override=None):
    from rova_agent.agents.f07.team import build_f07_team as _build
    return _build(user_id=user_id, run_id=run_id, storage=storage, tools_override=tools_override)


logger = structlog.get_logger(__name__)


# ---------------------------------------------------------------------------
# OTel span helper (testable module-level symbol)
# ---------------------------------------------------------------------------

def _otel_span(name: str, **attrs):
    """Context manager for an OTel span. Safe if OTel not initialised."""
    from contextlib import contextmanager

    @contextmanager
    def _span():
        try:
            from rova_agent.observability.otel import get_tracer
            tracer = get_tracer()
            with tracer.start_as_current_span(name) as span:
                for k, v in attrs.items():
                    span.set_attribute(k, str(v))
                yield span
        except Exception:
            yield None

    return _span()


class TickResult:
    """Serialisable result returned from run_tick()."""

    def __init__(
        self,
        run_id: str,
        stage: str,
        passed_preflight: bool,
        halt_reason: str | None,
        team_output: str,
        observation_id: str | None,
    ) -> None:
        self.run_id = run_id
        self.stage = stage
        self.passed_preflight = passed_preflight
        self.halt_reason = halt_reason
        self.team_output = team_output
        self.observation_id = observation_id

    def model_dump(self) -> dict[str, Any]:
        return {
            "run_id": self.run_id,
            "stage": self.stage,
            "passed_preflight": self.passed_preflight,
            "halt_reason": self.halt_reason,
            "team_output": self.team_output[:2000] if self.team_output else "",
            "observation_id": self.observation_id,
        }


async def _synthesise_f07_state(
    agent_state: Any,
    db_pool: Any,
) -> F07State:
    """
    Build F07State from AgentState + live budget reads.

    AgentState.usd_spent and AgentState.tokens_used are run-total counters.
    We read today's spend from usage_events for the daily cap check.
    Rate counters are read from agent_observations today.
    """
    from rova_agent.settings import get_settings
    settings = get_settings()

    user_id = str(agent_state.user_id)
    run_id = str(agent_state.run_id)

    # Daily cost spend
    usd_today = 0.0
    try:
        async with db_pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT COALESCE(SUM(cost_usd), 0.0) AS total
                FROM usage_events
                WHERE user_id = $1
                  AND occurred_at >= date_trunc('day', now() AT TIME ZONE 'UTC')
                """,
                user_id,
            )
        usd_today = float(row["total"]) if row else 0.0
    except Exception as exc:
        logger.warning("handlers.cost_read_failed", error=str(exc))

    # Rate counters from approval_queue today
    conn_today = 0
    dms_today = 0
    comments_today = 0
    try:
        async with db_pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT
                    COUNT(*) FILTER (WHERE action_type::text LIKE '%%connect%%') AS conn_count,
                    COUNT(*) FILTER (WHERE action_type::text LIKE '%%dm%%') AS dm_count,
                    COUNT(*) FILTER (WHERE action_type::text LIKE '%%comment%%') AS comment_count
                FROM approval_queue
                WHERE user_id = $1
                  AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC')
                """,
                user_id,
            )
        if row:
            conn_today = int(row["conn_count"] or 0)
            dms_today = int(row["dm_count"] or 0)
            comments_today = int(row["comment_count"] or 0)
    except Exception as exc:
        logger.warning("handlers.rate_read_failed", error=str(exc))

    params = agent_state.params if hasattr(agent_state, "params") else {}
    return F07State(
        goal_id=agent_state.run_id,   # run_id doubles as goal_id per brief 24
        user_id=agent_state.user_id,
        run_id=agent_state.run_id,
        target_role=params.get("target_role", "Software Engineer"),
        target_companies=params.get("target_companies", []),
        rate_budget_snapshot=RateBudgetSnapshot(
            connection_requests_today=conn_today,
            dms_today=dms_today,
            comments_today=comments_today,
        ),
        cost_budget_snapshot=CostBudgetSnapshot(
            usd_spent_today=usd_today,
            usd_cap_today=getattr(settings, "RUN_COST_CAP_USD", 5.0),
            usd_spent_run=agent_state.usd_spent,
            usd_cap_run=getattr(settings, "RUN_COST_CAP_USD", 50.0),
        ),
        tick=agent_state.tick,
        tick_started_at=datetime.now(timezone.utc),
    )


async def run_tick(
    user_id: str | UUID,
    goal_id: str | UUID,
    run_id: str | UUID,
    *,
    stage: str = "plan_tactics",
    stage_prompt: str | None = None,
    tools_override: dict[str, Any] | None = None,
    storage_override: Any = None,
) -> TickResult:
    """
    Main entry point called from Inngest step functions.

    Handles the full rehydrate→preflight→team.run→persist flow for one tick stage.

    Args:
        user_id:        Rova user UUID.
        goal_id:        Goal UUID (same as run_id in current schema).
        run_id:         Agent run UUID.
        stage:          Current stage name (for logging + observation).
        stage_prompt:   Optional override prompt. If None, a default is built
                        from F07State.to_prompt_context().
        tools_override: For testing: replace specific tools with mocks.
        storage_override: For testing: inject mock Agno storage.

    Returns:
        TickResult with preflight verdict + team output.
    """
    run_id_str = str(run_id)
    user_id_str = str(user_id)

    # Use module-level wrappers (patchable in tests)
    import rova_agent.agents.f07.handlers as _self
    idem_key = _self.make_correlation_id(run_id_str, stage, 0)

    # ── Idempotency short-circuit (before any DB/LLM work) ───────────────
    if await _self.observation_exists(idem_key):
        prior = await _self.fetch_observation_result(idem_key) or {}
        logger.info("run_tick.idempotent_replay", run_id=run_id_str, stage=stage)
        return TickResult(
            run_id=run_id_str,
            stage=stage,
            passed_preflight=prior.get("passed_preflight", True),
            halt_reason=prior.get("halt_reason"),
            team_output=prior.get("team_output", ""),
            observation_id=prior.get("observation_id"),
        )

    # ── Fetch DB pool (after idempotency so tests can short-circuit cleanly) ─
    db_pool = await _self.get_pool()
    step_id = await _self.record_step_started(run_id_str, stage, idem_key)

    # ── Load agent state ─────────────────────────────────────────────────
    agent_state = await _self.load_agent_state(run_id_str)

    # ── Synthesise F07State ──────────────────────────────────────────────
    f07_state = await _synthesise_f07_state(agent_state, db_pool)

    # ── Preflight (deterministic, no LLM) ────────────────────────────────
    verdict = await run_preflight(f07_state, db_pool=db_pool)
    f07_state.preflight = PreflightResult(
        passed=verdict.passed,
        checks=verdict.checks,
        halt_reason=verdict.halt_reason,
    )

    if not verdict.passed:
        # Halt: write observation and return early
        obs_id = str(uuid.uuid4())
        await _self.write_observation(
            run_id=run_id_str,
            stage=stage,
            idem_key=idem_key,
            kind="thought",
            content={"event": "preflight_halt", "halt_reason": verdict.halt_reason},
            output_json={"passed_preflight": False, "halt_reason": verdict.halt_reason},
        )
        await _self.record_step_complete(step_id, idem_key, {"passed_preflight": False})
        logger.warning(
            "run_tick.halted",
            run_id=run_id_str,
            stage=stage,
            halt_reason=verdict.halt_reason,
        )
        return TickResult(
            run_id=run_id_str,
            stage=stage,
            passed_preflight=False,
            halt_reason=verdict.halt_reason,
            team_output="",
            observation_id=verdict.observation_id,
        )

    # ── Build stage prompt ───────────────────────────────────────────────
    if stage_prompt is None:
        ctx = f07_state.to_prompt_context()
        stage_prompt = (
            f"Stage: {stage}\n"
            f"Goal: Land a {f07_state.target_role} interview.\n"
            f"Context: {ctx}\n"
            "Produce terse structured output. One thought, one action."
        )

    # ── Build Agno Team ──────────────────────────────────────────────────
    team = _self.build_f07_team(
        user_id=agent_state.user_id,
        run_id=agent_state.run_id,
        storage=storage_override,
        tools_override=tools_override,
    )

    # ── Run team (OTel span wraps the call) ──────────────────────────────
    team_output = ""
    try:
        with _otel_span(f"rova.agent.f07.{stage}", run_id=run_id_str, stage=stage):
            team_output = await asyncio.to_thread(team.run, stage_prompt)
        team_output = str(team_output)
    except Exception as exc:
        logger.error("run_tick.team_run_failed", run_id=run_id_str, stage=stage, error=str(exc))
        raise

    # ── Persist observation ──────────────────────────────────────────────
    obs_id = str(uuid.uuid4())
    await _self.write_observation(
        run_id=run_id_str,
        stage=stage,
        idem_key=idem_key,
        kind="outcome",
        content={"stage": stage, "output_preview": team_output[:500]},
        output_json={
            "passed_preflight": True,
            "team_output": team_output[:2000],
            "observation_id": obs_id,
        },
    )
    await _self.record_step_complete(step_id, idem_key, {"passed_preflight": True})

    logger.info("run_tick.complete", run_id=run_id_str, stage=stage)
    return TickResult(
        run_id=run_id_str,
        stage=stage,
        passed_preflight=True,
        halt_reason=None,
        team_output=team_output,
        observation_id=obs_id,
    )


async def handle_approval(
    user_id: str | UUID,
    run_id: str | UUID,
    queue_id: str,
    decision: str,
    *,
    tools_override: dict[str, Any] | None = None,
    storage_override: Any = None,
) -> dict[str, Any]:
    """
    Called when an approval decision arrives (rova/approval.decided event).

    Builds the team and invokes Actor with a targeted prompt so it can
    call send_via_linkedin for the approved queue_id.

    Args:
        user_id:   Rova user UUID.
        run_id:    Agent run UUID.
        queue_id:  approval_queue row id that was decided.
        decision:  "approved" | "rejected".
        tools_override: For testing.
        storage_override: For testing.

    Returns:
        dict with result keys.
    """
    run_id_str = str(run_id)
    user_id_str = str(user_id)

    if decision != "approved":
        logger.info("handle_approval.rejected", run_id=run_id_str, queue_id=queue_id)
        return {"run_id": run_id_str, "queue_id": queue_id, "decision": decision, "sent": False}

    stage = f"execute_action:{queue_id}"
    actor_prompt = (
        f"The user approved queue_id={queue_id}. "
        "Call send_via_linkedin to execute this action. "
        "Then call record_outcome with the result. "
        "One thought, one tool call."
    )

    result = await run_tick(
        user_id=user_id,
        goal_id=run_id,   # goal_id == run_id in current schema
        run_id=run_id,
        stage=stage,
        stage_prompt=actor_prompt,
        tools_override=tools_override,
        storage_override=storage_override,
    )

    return result.model_dump() | {"queue_id": queue_id, "decision": decision, "sent": result.passed_preflight}
