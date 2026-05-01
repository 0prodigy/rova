"""
Run-control Inngest handlers — Wave 1 ticket W1-T4.

Three operator-initiated transitions, one Inngest function each. Mirrors
`workflows/goal_activated._resume_after_card` (the working resume template
per design doc §4.5):

  * `rova/run.resume.requested` — bare resume from a paused checkpoint or
    `Command(resume={"action":"force_resume", "by":user_id})` for a run that
    was awaiting human input.
  * `rova/run.pause.requested`  — flip status to `paused`. Does NOT touch
    the graph; the graph is event-driven and any in-flight invoke completes
    naturally. The pause guard in `goal_activated._drive_real_graph`
    prevents a fresh invoke on a paused row.
  * `rova/run.cancel.requested` — flip status to `cancelled`. No graph
    interaction; cancelled runs are dead.

Illegal-state transitions write an `operator_alerts` row and exit cleanly.
"""
from __future__ import annotations

import json
from typing import Any

import inngest
import structlog

logger = structlog.get_logger(__name__)


# ── Event name constants ─────────────────────────────────────────────────────

RUN_RESUME_REQUESTED = "rova/run.resume.requested"
RUN_PAUSE_REQUESTED = "rova/run.pause.requested"
RUN_CANCEL_REQUESTED = "rova/run.cancel.requested"


# Statuses for which a manual resume is legal (§4.5).
RESUMABLE_STATUSES = ("paused", "blocked", "awaiting_human")
# Terminal / already-paused statuses for which a pause is a no-op.
PAUSE_NOOP_STATUSES = ("done", "failed", "cancelled", "paused")
# Terminal statuses for which a cancel is a no-op.
CANCEL_NOOP_STATUSES = ("done", "failed", "cancelled")


def register_run_control_functions(client: inngest.Inngest) -> list[Any]:
    @client.create_function(
        fn_id="run-resume-requested",
        trigger=inngest.TriggerEvent(event=RUN_RESUME_REQUESTED),
        retries=1,
    )
    async def run_resume_handler(
        ctx: inngest.Context, step: inngest.Step,
    ) -> dict:
        data = ctx.event.data or {}
        run_id: str = data.get("run_id", "")
        user_id: str = data.get("user_id", "")
        reason: str = data.get("reason") or ""
        if not run_id or not user_id:
            raise ValueError(
                f"{RUN_RESUME_REQUESTED} missing run_id or user_id",
            )
        logger.info(
            "run_control.resume_requested",
            run_id=run_id, user_id=user_id, reason=reason,
        )
        result = await step.run(
            "run-resume",
            lambda: _handle_resume(
                run_id=run_id, user_id=user_id, reason=reason,
            ),
        )
        return {"run_id": run_id, **result}

    @client.create_function(
        fn_id="run-pause-requested",
        trigger=inngest.TriggerEvent(event=RUN_PAUSE_REQUESTED),
        retries=1,
    )
    async def run_pause_handler(
        ctx: inngest.Context, step: inngest.Step,
    ) -> dict:
        data = ctx.event.data or {}
        run_id: str = data.get("run_id", "")
        user_id: str = data.get("user_id", "")
        reason: str = data.get("reason") or ""
        if not run_id or not user_id:
            raise ValueError(
                f"{RUN_PAUSE_REQUESTED} missing run_id or user_id",
            )
        logger.info(
            "run_control.pause_requested",
            run_id=run_id, user_id=user_id, reason=reason,
        )
        result = await step.run(
            "run-pause",
            lambda: _handle_pause(
                run_id=run_id, user_id=user_id, reason=reason,
            ),
        )
        return {"run_id": run_id, **result}

    @client.create_function(
        fn_id="run-cancel-requested",
        trigger=inngest.TriggerEvent(event=RUN_CANCEL_REQUESTED),
        retries=1,
    )
    async def run_cancel_handler(
        ctx: inngest.Context, step: inngest.Step,
    ) -> dict:
        data = ctx.event.data or {}
        run_id: str = data.get("run_id", "")
        user_id: str = data.get("user_id", "")
        reason: str = data.get("reason") or ""
        if not run_id or not user_id:
            raise ValueError(
                f"{RUN_CANCEL_REQUESTED} missing run_id or user_id",
            )
        logger.info(
            "run_control.cancel_requested",
            run_id=run_id, user_id=user_id, reason=reason,
        )
        result = await step.run(
            "run-cancel",
            lambda: _handle_cancel(
                run_id=run_id, user_id=user_id, reason=reason,
            ),
        )
        return {"run_id": run_id, **result}

    return [run_resume_handler, run_pause_handler, run_cancel_handler]


# ── Resume ───────────────────────────────────────────────────────────────────


async def _handle_resume(
    *, run_id: str, user_id: str, reason: str,
) -> dict:
    from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
    from langgraph.types import Command
    from rova_agent.agents.graph import build_real_graph
    from rova_agent.db import get_pool
    from rova_agent.settings import get_settings

    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT user_id::text AS user_id, status::text AS status "
            "FROM public.agent_runs WHERE id = $1::uuid",
            run_id,
        )
    if row is None:
        logger.warning("run_control.resume_no_row", run_id=run_id)
        return {"action": "noop", "reason": "no_row"}

    status = row["status"]
    owner_id = row["user_id"]

    if status not in RESUMABLE_STATUSES:
        await _emit_alert(
            user_id=owner_id,
            alert_kind="manual_resume_illegal_state",
            run_id=run_id,
            message=(
                f"Resume requested on run in status='{status}'. "
                f"Resume is only legal for {RESUMABLE_STATUSES}."
            ),
            details={"status": status, "reason": reason, "by": user_id},
        )
        return {"action": "noop", "reason": "illegal_state", "status": status}

    settings = get_settings()
    async with AsyncPostgresSaver.from_conn_string(
        settings.SUPABASE_DATABASE_URL,
    ) as checkpointer:
        graph = build_real_graph(checkpointer=checkpointer)
        config = {"configurable": {"thread_id": run_id}}
        state_snap = await graph.aget_state(config)

        snap_next = tuple(state_snap.next or ())
        snap_values = state_snap.values or {}

        if not snap_next and not snap_values:
            # No checkpoint at all — graph never reached a savepoint.
            # For a `paused` row with no checkpoint we still flip status back
            # to `running` and clear `paused_at` so the operator's force-
            # resume click is visibly effective in the UI. The graph has no
            # state to advance, so we just unstick the flag and emit an
            # alert for audit. For `awaiting_human` / `blocked` we leave the
            # row as-is — those states encode genuine wait conditions that
            # a bare resume cannot satisfy.
            await _emit_alert(
                user_id=owner_id,
                alert_kind="manual_resume_no_checkpoint",
                run_id=run_id,
                message=(
                    "Resume requested but the run has no LangGraph "
                    "checkpoint to resume from."
                ),
                details={"status": status, "reason": reason, "by": user_id},
            )
            if status == "paused":
                async with pool.acquire() as conn:
                    await conn.execute(
                        """
                        UPDATE public.agent_runs
                           SET status = 'running',
                               resumed_at = now(),
                               paused_at = NULL
                         WHERE id = $1::uuid
                           AND status = 'paused'
                        """,
                        run_id,
                    )
                return {
                    "action": "unstuck",
                    "reason": "no_checkpoint_paused_unstuck",
                }
            return {"action": "noop", "reason": "no_checkpoint"}

        if status == "paused" and not snap_next:
            # Bare resume from last saved checkpoint.
            final = await graph.ainvoke(None, config=config)
            action = "bare_resume"
        elif status == "awaiting_human":
            final = await graph.ainvoke(
                Command(resume={"action": "force_resume", "by": user_id}),
                config=config,
            )
            action = "force_resume"
        elif status == "paused":
            # Paused mid-stride (graph still has a pending node). A bare
            # resume continues from the next pending node.
            final = await graph.ainvoke(None, config=config)
            action = "bare_resume"
        else:
            # status == 'blocked' with a pending node — per §4.5 brief,
            # this falls through to no-checkpoint. Caller can re-plan via
            # a separate flow.
            await _emit_alert(
                user_id=owner_id,
                alert_kind="manual_resume_no_checkpoint",
                run_id=run_id,
                message=(
                    "Resume requested on a blocked run; no force-resume "
                    "primitive applies. Operator should re-plan."
                ),
                details={"status": status, "reason": reason, "by": user_id},
            )
            return {"action": "noop", "reason": "blocked_no_resume"}

    # On success, if the graph entered with status='paused' the row is still
    # 'paused' in the DB (the graph doesn't write status); flip it back to
    # running and stamp resumed_at. For awaiting_human the graph itself
    # transitions status forward, so we don't overwrite.
    if status == "paused":
        async with pool.acquire() as conn:
            await conn.execute(
                """
                UPDATE public.agent_runs
                   SET status = 'running',
                       resumed_at = now(),
                       paused_at = NULL
                 WHERE id = $1::uuid
                   AND status = 'paused'
                """,
                run_id,
            )

    return {
        "action": action,
        "status": (final or {}).get("status") if isinstance(final, dict) else None,
        "wait_reason": (final or {}).get("wait_reason") if isinstance(final, dict) else None,
    }


# ── Pause ────────────────────────────────────────────────────────────────────


async def _handle_pause(
    *, run_id: str, user_id: str, reason: str,
) -> dict:
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT user_id::text AS user_id, status::text AS status "
            "FROM public.agent_runs WHERE id = $1::uuid",
            run_id,
        )
    if row is None:
        logger.warning("run_control.pause_no_row", run_id=run_id)
        return {"action": "noop", "reason": "no_row"}

    status = row["status"]
    owner_id = row["user_id"]

    if status in PAUSE_NOOP_STATUSES:
        await _emit_alert(
            user_id=owner_id,
            alert_kind="pause_already_terminal",
            run_id=run_id,
            message=(
                f"Pause requested on run in status='{status}'. "
                f"No-op."
            ),
            details={"status": status, "reason": reason, "by": user_id},
        )
        return {"action": "noop", "reason": "terminal_or_paused", "status": status}

    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE public.agent_runs
               SET status = 'paused',
                   paused_at = now()
             WHERE id = $1::uuid
            """,
            run_id,
        )
    return {"action": "paused", "previous_status": status}


# ── Cancel ───────────────────────────────────────────────────────────────────


async def _handle_cancel(
    *, run_id: str, user_id: str, reason: str,
) -> dict:
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT user_id::text AS user_id, status::text AS status "
            "FROM public.agent_runs WHERE id = $1::uuid",
            run_id,
        )
    if row is None:
        logger.warning("run_control.cancel_no_row", run_id=run_id)
        return {"action": "noop", "reason": "no_row"}

    status = row["status"]

    if status in CANCEL_NOOP_STATUSES:
        return {"action": "noop", "reason": "already_terminal", "status": status}

    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE public.agent_runs
               SET status = 'cancelled',
                   last_error = $2
             WHERE id = $1::uuid
            """,
            run_id,
            f"cancelled by {user_id}",
        )
    return {"action": "cancelled", "previous_status": status}


# ── operator_alerts helper ───────────────────────────────────────────────────


async def _emit_alert(
    *,
    user_id: str,
    alert_kind: str,
    run_id: str,
    message: str,
    details: dict,
) -> None:
    """Insert an operator_alerts row. Idempotent via the unique index on
    (user_id, alert_kind, subject_table, subject_id)."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    sql = """
        INSERT INTO public.operator_alerts
            (user_id, product, alert_kind, severity,
             subject_table, subject_id, message, details)
        VALUES
            ($1::uuid, 'platform', $2, 'warn',
             'agent_runs', $3::uuid, $4, $5::jsonb)
        ON CONFLICT (user_id, alert_kind, subject_table, subject_id)
            DO NOTHING
    """
    try:
        async with pool.acquire() as conn:
            await conn.execute(
                sql,
                user_id, alert_kind, run_id, message, json.dumps(details),
            )
    except Exception as exc:
        logger.warning(
            "run_control.alert_insert_failed",
            run_id=run_id, alert_kind=alert_kind, error=str(exc),
        )


__all__ = [
    "RUN_RESUME_REQUESTED",
    "RUN_PAUSE_REQUESTED",
    "RUN_CANCEL_REQUESTED",
    "register_run_control_functions",
]
