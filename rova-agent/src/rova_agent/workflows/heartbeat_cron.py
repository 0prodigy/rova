"""
Heartbeat cron — Wave 1 ticket W1-T3.

Per design doc §4.4, the agent loop is event-driven; there is no polling
"tick". The heartbeat cron is the only periodic surface and it is read-only:
for every non-terminal `agent_runs` row it fetches the LangGraph state via
`graph.aget_state(...)` (which does not advance the graph) and updates the
visibility columns the UI reads (§4.3): `last_heartbeat_at`, `current_node`,
`current_step`, `current_thought`, `wait_reason`.

If a run's snapshot has no `next` node and no pending tasks while the row is
still non-terminal, that's a stuck run; we log an `agent_observations` row
with `kind='heartbeat.stuck_no_next'`. We do NOT flip status to `blocked` —
that's an explicit transition, not a cron's job.

Cron interval: Inngest OSS only supports 5-field cron (1-minute minimum), so
the schedule is `* * * * *` — the closest the scheduler supports to the
30-second cadence the design doc envisions.

Failure mode: each row's update is wrapped in its own try/except so one
failed row never kills the cron. The cron itself never raises.
"""
from __future__ import annotations

import json
from typing import Any

import inngest
import structlog

logger = structlog.get_logger(__name__)


# Status values that the cron should skip (terminal or pre-pickup).
SKIP_STATUSES = ("done", "failed", "cancelled", "paused", "queued")


def register_heartbeat_cron_functions(client: inngest.Inngest) -> list[Any]:
    @client.create_function(
        fn_id="heartbeat-cron",
        trigger=inngest.TriggerCron(cron="* * * * *"),
        retries=0,
    )
    async def heartbeat_cron_handler(
        ctx: inngest.Context, step: inngest.Step,
    ) -> dict:
        logger.info("heartbeat_cron.starting")
        result = await step.run("heartbeat-tick", lambda: _heartbeat_tick())
        logger.info("heartbeat_cron.complete", **result)
        return result

    return [heartbeat_cron_handler]


# ── Implementation ───────────────────────────────────────────────────────────


async def _heartbeat_tick() -> dict:
    """Iterate non-terminal runs, snapshot LangGraph state, update visibility
    columns. Sequential per-row; user scale is small. Returns counters."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    skip_csv = ",".join(f"'{s}'" for s in SKIP_STATUSES)
    select_sql = f"""
        SELECT id::text AS id
          FROM public.agent_runs
         WHERE status::text NOT IN ({skip_csv})
           AND goal IS DISTINCT FROM 'match_scoring'
    """
    async with pool.acquire() as conn:
        rows = await conn.fetch(select_sql)

    advanced = 0
    stuck = 0
    errored = 0
    for row in rows:
        run_id = row["id"]
        try:
            outcome = await _heartbeat_run(run_id=run_id)
            if outcome == "stuck":
                stuck += 1
            else:
                advanced += 1
        except Exception as exc:
            errored += 1
            logger.warning(
                "heartbeat_cron.row_failed", run_id=run_id, error=str(exc),
            )
            try:
                await _record_observation(
                    run_id=run_id,
                    kind="heartbeat.error",
                    thought=f"heartbeat error: {str(exc)[:160]}",
                )
            except Exception as inner:  # never raise out of cron
                logger.warning(
                    "heartbeat_cron.observation_failed",
                    run_id=run_id, error=str(inner),
                )

    return {
        "candidates": len(rows),
        "advanced": advanced,
        "stuck": stuck,
        "errored": errored,
    }


async def _heartbeat_run(*, run_id: str) -> str:
    """Snapshot one run and update its visibility columns. Returns 'stuck'
    if the snapshot has no `next` and no pending tasks, else 'advanced'."""
    from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
    from rova_agent.agents.graph import build_real_graph
    from rova_agent.settings import get_settings

    settings = get_settings()
    async with AsyncPostgresSaver.from_conn_string(
        settings.SUPABASE_DATABASE_URL,
    ) as checkpointer:
        graph = build_real_graph(checkpointer=checkpointer)
        config = {"configurable": {"thread_id": run_id}}
        state_snap = await graph.aget_state(config)

    next_tuple = tuple(state_snap.next or ())
    values: dict = state_snap.values or {}
    tasks = tuple(getattr(state_snap, "tasks", ()) or ())

    current_node = next_tuple[0] if next_tuple else None
    current_step = values.get("current_node_id")
    # current_thought is not on the canonical GoalState TypedDict; the
    # observer/executor may set it ad-hoc. .get() and accept None.
    current_thought = values.get("current_thought")
    raw_wait = values.get("wait_reason")
    wait_reason = raw_wait if raw_wait else "none"
    # W2-T2: project canonical state.status onto the row. Without this,
    # `agent_runs.status` stays at "running" forever after the graph
    # naturally pauses at a HITL interrupt (status="awaiting_human"); the
    # brief's success criterion `status IN ('awaiting_human','done')`
    # depends on this projection. We only narrow status — never widen
    # back to running from a terminal — by guarding the SET below.
    canonical_status = values.get("status")
    valid_statuses = {
        "queued", "intake", "planning", "running",
        "awaiting_tool", "awaiting_human", "blocked",
        "paused", "done", "failed", "cancelled",
    }
    if canonical_status not in valid_statuses:
        canonical_status = None

    update_sql = """
        UPDATE public.agent_runs
           SET last_heartbeat_at = now(),
               current_node      = $2,
               current_step      = $3,
               current_thought   = $4,
               wait_reason       = $5::agent_wait_reason,
               status            = COALESCE($6::agent_run_status, status)
         WHERE id = $1::uuid
    """
    from rova_agent.db import get_pool
    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            update_sql,
            run_id, current_node, current_step, current_thought, wait_reason,
            canonical_status,
        )

    if not next_tuple and not tasks:
        # No pending node and no interrupted tasks — the graph has nothing
        # to do but the row is non-terminal. Surface as a stuck observation.
        await _record_observation(
            run_id=run_id,
            kind="heartbeat.stuck_no_next",
            thought="heartbeat: no next node and no pending tasks",
        )
        return "stuck"
    return "advanced"


async def _record_observation(
    *, run_id: str, kind: str, thought: str,
) -> None:
    """Insert an agent_observations row. The BEFORE-INSERT compat trigger
    fills user_id from agent_runs. tick=0, node_id='heartbeat_cron'.

    `thought` is truncated to 200 chars per the column CHECK constraint.
    """
    from rova_agent.db import get_pool

    pool = await get_pool()
    sql = """
        INSERT INTO public.agent_observations
            (run_id, tick, node_id, thought, action, outcome,
             stage, kind, observed_at)
        VALUES
            ($1::uuid, 0, 'heartbeat_cron', $2, '{}'::jsonb, '{}'::jsonb,
             'heartbeat', $3, now())
    """
    async with pool.acquire() as conn:
        await conn.execute(sql, run_id, thought[:200], kind)


__all__ = ["register_heartbeat_cron_functions"]
