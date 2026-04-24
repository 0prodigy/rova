"""
Cron-triggered Inngest functions.

  daily_tick_cron   — 03:00 UTC daily — schedules next-day tick per active run
  weekly_report_cron — 15:00 UTC Monday — weekly report per user
  outcome_poll_cron — every 30 min — polls adapter inbox + analytics for active runs
  billing_reconcile_cron — 02:00 UTC daily — reconcile usage events to billing records
  memory_hard_delete — 30-day-delayed hard delete (triggered by event, not cron)
"""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from typing import Any

import inngest
import structlog

logger = structlog.get_logger(__name__)

_RETRY_CONFIG = 3  # Inngest 0.4.x accepts an int


def register_cron_functions(client: inngest.Inngest) -> list[Any]:
    """Register all cron functions and return them for serve()."""
    @client.create_function(
        fn_id="daily-tick-cron",
        trigger=inngest.TriggerCron(cron="* 3 * * *"),
        retries=_RETRY_CONFIG,
    )
    async def daily_tick_cron(ctx: inngest.Context, step: inngest.Step) -> dict[str, Any]:
        """
        03:00 UTC daily: for each active run, emit a rova/goal.tick event
        at the run's preferred run_hour_utc (from goal_params), or immediately.

        Uses step.sleep_until for per-run scheduling to match user local time.
        """
        active_runs = await _fetch_active_runs()

        total = 0
        for run in active_runs:
            run_id = run["id"]
            user_id = run["user_id"]
            goal = run["goal"]
            run_hour = run.get("run_hour_utc", 9)  # default 09:00 UTC

            now = datetime.now(timezone.utc)
            target = now.replace(hour=run_hour, minute=0, second=0, microsecond=0)
            if target <= now:
                # Already past today's target hour — schedule for next cycle
                from datetime import timedelta
                target = target + timedelta(days=1)

            # Use a unique step name per run to allow per-run sleep
            await step.sleep_until(f"tick_sleep_{run_id}", target)

            await _emit_goal_tick(run_id, user_id, goal)
            total += 1
            logger.info("daily_tick.dispatched", run_id=run_id, target=target.isoformat())

        return {"runs_ticked": total, "triggered_at": datetime.now(timezone.utc).isoformat()}

    @client.create_function(
        fn_id="weekly-report-cron",
        trigger=inngest.TriggerCron(cron="0 15 * * 1"),  # Monday 15:00 UTC
        retries=_RETRY_CONFIG,
    )
    async def weekly_report_cron(ctx: inngest.Context, step: inngest.Step) -> dict[str, Any]:
        """
        Monday 15:00 UTC: fan out weekly report per user with active runs.
        Uses Inngest event fan-out (not parallel steps) for unbounded user count.
        """
        user_runs = await _fetch_users_with_active_runs()

        await _emit_weekly_report_events(user_runs)

        return {
            "users_with_reports": len(user_runs),
            "triggered_at": datetime.now(timezone.utc).isoformat(),
        }

    @client.create_function(
        fn_id="outcome-poll-cron",
        trigger=inngest.TriggerCron(cron="*/30 * * * *"),
        retries=_RETRY_CONFIG,
    )
    async def outcome_poll_cron(ctx: inngest.Context, step: inngest.Step) -> dict[str, Any]:
        """
        Every 30 minutes: poll adapter inbox + analytics for all active runs.
        Each active run with pending outcomes gets a rova/run.outcome_poll event.
        """
        runs_needing_poll = await _fetch_runs_needing_poll()

        for run in runs_needing_poll:
            await _poll_run_outcomes(run["id"])

        return {
            "runs_polled": len(runs_needing_poll),
            "triggered_at": datetime.now(timezone.utc).isoformat(),
        }

    @client.create_function(
        fn_id="billing-reconcile-cron",
        trigger=inngest.TriggerCron(cron="0 2 * * *"),
        retries=_RETRY_CONFIG,
    )
    async def billing_reconcile_cron(ctx: inngest.Context, step: inngest.Step) -> dict[str, Any]:
        """
        02:00 UTC daily: reconcile usage_events to billing records.
        Aggregates token/cost counts per user for the previous day.
        """
        yesterday = await _compute_yesterday_window()

        reconciled = await _reconcile_usage(yesterday["start"], yesterday["end"])

        return {
            "date": yesterday["start"],
            "users_reconciled": reconciled,
            "triggered_at": datetime.now(timezone.utc).isoformat(),
        }

    @client.create_function(
        fn_id="memory-hard-delete",
        trigger=inngest.TriggerEvent(event="rova/memory.hard_delete"),
        retries=_RETRY_CONFIG,
    )
    async def memory_hard_delete(ctx: inngest.Context, step: inngest.Step) -> dict[str, Any]:
        """
        30-day-delayed hard delete of user memory (GDPR compliance).
        Event should be emitted with a 30-day delay from the deletion request.
        """
        user_id: str = ctx.event.data["user_id"]

        # Safety: confirm deletion was not rescinded
        deletion_active = await _check_deletion_active(user_id)
        if not deletion_active:
            return {"skipped": True, "reason": "deletion_rescinded", "user_id": user_id}

        rows_deleted = await _hard_delete_user_memory(user_id)

        logger.info("memory.hard_deleted", user_id=user_id, rows=rows_deleted)
        return {"user_id": user_id, "rows_deleted": rows_deleted}

    return [
        daily_tick_cron,
        weekly_report_cron,
        outcome_poll_cron,
        billing_reconcile_cron,
        memory_hard_delete,
    ]


# ── DB helpers ────────────────────────────────────────────────────────────


async def _fetch_active_runs() -> list[dict[str, Any]]:
    """Return all runs with status='running' or 'waiting_approval'."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT r.id, r.user_id,
                   COALESCE(r.goal, r.goal_type::text) AS goal,
                   COALESCE(
                     (r.state_json::jsonb -> 'params' ->> 'run_hour_utc')::int,
                     (r.state::jsonb -> 'params' ->> 'run_hour_utc')::int,
                     9
                   ) AS run_hour_utc
            FROM agent_runs r
            WHERE r.status IN ('running', 'waiting_approval')
            ORDER BY r.started_at
            """
        )
    return [dict(r) for r in rows]


async def _fetch_users_with_active_runs() -> list[dict[str, Any]]:
    """Return {user_id, run_ids[]} for users with active runs."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT user_id, array_agg(id::text) AS run_ids
            FROM agent_runs
            WHERE status IN ('running', 'waiting_approval')
            GROUP BY user_id
            """
        )
    return [{"user_id": str(r["user_id"]), "run_ids": list(r["run_ids"])} for r in rows]


async def _fetch_runs_needing_poll() -> list[dict[str, Any]]:
    """Return runs that have sent actions without recorded outcomes."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT DISTINCT r.id, r.goal, r.user_id
            FROM agent_runs r
            JOIN agent_observations o ON o.run_id = r.id
            WHERE r.status = 'running'
              AND o.kind = 'action'
              AND NOT EXISTS (
                SELECT 1 FROM agent_observations o2
                WHERE o2.run_id = r.id
                  AND o2.kind = 'outcome'
                  AND o2.content_json::jsonb ->> 'action_id' = o.content_json::jsonb ->> 'action_id'
              )
            LIMIT 100
            """
        )
    return [
        {
            "id": str(r["id"]),
            "goal": r["goal"],
            "user_id": str(r["user_id"]),
        }
        for r in rows
    ]


async def _emit_goal_tick(run_id: str, user_id: str, goal: str) -> None:
    from rova_agent.workflows import get_inngest_client
    from rova_agent.db import get_pool

    # Get current tick count
    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT state_json FROM agent_runs WHERE id = $1",
            run_id,
        )
    tick = 0
    if row:
        try:
            state_data = json.loads(row["state_json"]) if isinstance(row["state_json"], str) else dict(row["state_json"])
            tick = state_data.get("tick", 0)
        except Exception:
            pass

    client = get_inngest_client()
    await client.send(
        inngest.Event(
            name="rova/goal.tick",
            id=f"{run_id}:daily_tick:{tick}",
            data={
                "run_id": run_id,
                "user_id": user_id,
                "goal": goal,
                "tick": tick,
            },
        ),
    )


async def _emit_weekly_report_events(user_runs: list[dict]) -> None:
    from rova_agent.workflows import get_inngest_client

    client = get_inngest_client()
    events = [
        inngest.Event(
            name="rova/goal.weekly_report",
            data={
                "user_id": ur["user_id"],
                "run_ids": ur["run_ids"],
            },
        )
        for ur in user_runs
    ]
    if events:
        await client.send(events)


async def _poll_run_outcomes(run_id: str) -> None:
    """Emit a poll event for a run; adapter polling handled by outcome.observed consumer."""
    from rova_agent.workflows import get_inngest_client

    client = get_inngest_client()
    await client.send(
        inngest.Event(
            name="rova/run.outcome_poll",
            data={"run_id": run_id},
        ),
    )


async def _compute_yesterday_window() -> dict[str, str]:
    from datetime import timedelta

    now = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    yesterday = now - timedelta(days=1)
    return {
        "start": yesterday.isoformat(),
        "end": now.isoformat(),
    }


async def _reconcile_usage(start: str, end: str) -> int:
    """
    Aggregate usage_events rows into daily billing records.
    Returns count of users reconciled.
    """
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT user_id,
                   SUM(tokens_prompt + tokens_completion) AS total_tokens,
                   SUM(cost_usd) AS total_cost_usd,
                   COUNT(*) AS event_count
            FROM usage_events
            WHERE created_at >= $1::timestamptz AND created_at < $2::timestamptz
            GROUP BY user_id
            """,
            start,
            end,
        )

        for row in rows:
            await conn.execute(
                """
                INSERT INTO billing_daily_usage
                    (user_id, date, total_tokens, total_cost_usd, event_count)
                VALUES ($1, $2::date, $3, $4, $5)
                ON CONFLICT (user_id, date) DO UPDATE
                SET total_tokens = EXCLUDED.total_tokens,
                    total_cost_usd = EXCLUDED.total_cost_usd,
                    event_count = EXCLUDED.event_count
                """,
                str(row["user_id"]),
                start[:10],
                int(row["total_tokens"] or 0),
                float(row["total_cost_usd"] or 0.0),
                int(row["event_count"]),
            )

    return len(rows)


async def _check_deletion_active(user_id: str) -> bool:
    """Return True if the deletion request is still active (not rescinded)."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT 1 FROM user_deletion_requests
            WHERE user_id = $1 AND status = 'pending'
            LIMIT 1
            """,
            user_id,
        )
    return row is not None


async def _hard_delete_user_memory(user_id: str) -> int:
    """
    GDPR hard delete: remove all user memory from Agno + our tables.
    Returns total rows deleted.
    """
    from rova_agent.db import get_pool

    pool = await get_pool()
    total_deleted = 0
    async with pool.acquire() as conn:
        # Delete from our memory table
        result = await conn.fetchrow(
            "DELETE FROM agent_memory_long WHERE user_id = $1 RETURNING count(*)",
            user_id,
        )
        if result:
            total_deleted += result["count"] or 0

        # Delete from Agno sessions
        result = await conn.fetchrow(
            """
            DELETE FROM agno_sessions.agno_agent_sessions WHERE user_id = $1
            RETURNING count(*)
            """,
            user_id,
        )
        if result:
            total_deleted += result["count"] or 0

        # Mark deletion as complete
        await conn.execute(
            """
            UPDATE user_deletion_requests
            SET status = 'complete', completed_at = $1
            WHERE user_id = $2
            """,
            datetime.now(timezone.utc),
            user_id,
        )

    return total_deleted
