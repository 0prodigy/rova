"""
Event-triggered Inngest functions.

Handlers:
  - goal.activated  → create agent_run row + kick off first step
  - approval.decided → mark approval_queue row + emit stage_done
  - outcome.observed → ingest outcome + trigger learn step
"""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from typing import Any

import inngest
import structlog

from rova_agent.workflows.state import (
    ApprovalDecidedData,
    GoalActivatedData,
    GoalType,
    OutcomeObservedData,
    RunStatus,
)

logger = structlog.get_logger(__name__)

_RETRY_CONFIG = 3  # Inngest 0.4.x accepts an int


def register_trigger_functions(client: inngest.Inngest) -> list[Any]:
    """Register trigger functions and return them for serve()."""

    @client.create_function(
        fn_id="goal-activated-init",
        trigger=inngest.TriggerEvent(event="rova/goal.activated"),
        retries=_RETRY_CONFIG,
    )
    async def goal_activated_init(ctx: inngest.Context, step: inngest.Step) -> dict[str, Any]:
        """
        Handle goal.activated event when stage is absent (first activation).
        Creates the agent_run row and emits the first step.

        NOTE: F-07 and F-08 functions also listen to rova/goal.activated but
        guard by event_data["goal"]. This handler fires on ALL activations and
        ensures the DB row exists before the goal-specific functions run.
        Idempotent via ON CONFLICT DO NOTHING.
        """
        import traceback as _tb
        event_data = ctx.event.data
        run_id: str = event_data["run_id"]
        stage: str = event_data.get("stage", "")

        # Only run on initial activation (no stage = first call)
        if stage and stage != "prerequisites_check":
            return {"skipped": True, "reason": "not_initial_activation"}

        try:
            payload = GoalActivatedData.model_validate(event_data)
            await _create_agent_run(payload, run_id)
            goal_str = payload.goal.value if hasattr(payload.goal, "value") else str(payload.goal)
            logger.info(
                "goal_activated.init",
                run_id=run_id,
                goal=goal_str,
                user_id=payload.user_id,
            )
            return {"run_id": run_id, "goal": goal_str, "created": True}
        except Exception as exc:
            logger.error(
                "goal_activated.init.failed",
                run_id=run_id,
                error=str(exc),
                traceback=_tb.format_exc(),
            )
            raise

    @client.create_function(
        fn_id="approval-decided-handler",
        trigger=inngest.TriggerEvent(event="rova/approval.decided"),
        retries=_RETRY_CONFIG,
    )
    async def approval_decided_handler(
        ctx: inngest.Context, step: inngest.Step
    ) -> dict[str, Any]:
        """
        Handle approval.decided event (emitted by Next.js /api/agent/approvals/[id]/approve|reject).

        1. Mark approval_queue row with the decision.
        2. If approved: emit rova/goal.activated with stage=execute_action.
        3. If rejected: update run status to paused.

        The wait_for_event("rova/approval.decided") in the goal function also
        receives this event and resumes the waiting step.
        """
        event_data = ctx.event.data
        payload = ApprovalDecidedData.model_validate(event_data)

        logger.info(
            "approval.decided",
            queue_id=payload.queue_id,
            run_id=payload.run_id,
            decision=payload.decision,
        )

        await _mark_approval_queue(payload)

        if payload.decision == "approved":
            await _emit_execute_stage(payload.run_id, payload.decision)
        else:
            await _mark_run_paused(payload.run_id)

        return {
            "queue_id": payload.queue_id,
            "run_id": payload.run_id,
            "decision": payload.decision,
        }

    @client.create_function(
        fn_id="outcome-observed-handler",
        trigger=inngest.TriggerEvent(event="rova/outcome.observed"),
        retries=_RETRY_CONFIG,
    )
    async def outcome_observed_handler(
        ctx: inngest.Context, step: inngest.Step
    ) -> dict[str, Any]:
        """
        Handle outcome.observed event (emitted by Zernio webhooks or analytics polling).

        1. Ingest the outcome into agent_observations.
        2. Update the SentAction outcome field in AgentState.
        3. Emit rova/goal.activated with stage=learn to trigger the learning step.
        """
        event_data = ctx.event.data
        payload = OutcomeObservedData.model_validate(event_data)

        logger.info(
            "outcome.observed",
            run_id=payload.run_id,
            action_id=payload.action_id,
            outcome_type=payload.outcome_type,
        )

        await _ingest_outcome(payload)

        await _emit_learn_stage(payload.run_id)

        return {"run_id": payload.run_id, "action_id": payload.action_id}

    @client.create_function(
        fn_id="question-answered-handler",
        trigger=inngest.TriggerEvent(event="rova/question.answered"),
        retries=_RETRY_CONFIG,
    )
    async def question_answered_handler(
        ctx: inngest.Context, step: inngest.Step
    ) -> dict[str, Any]:
        """
        Handle rova/question.answered (Action Center).

        Writes the answer to agent_questions (idempotent re-fire safe).
        Does NOT resume the run directly — the originating stage's
        step.wait_for_event (keyed on question_id) resumes on the same
        event. Also records a follow-up agent_observations row.
        """
        data = ctx.event.data
        question_id: str = data["question_id"]
        answer_value: str | None = data.get("answer_value")
        answer_note: str | None = data.get("answer_note")
        status: str = data.get("status", "answered")

        logger.info(
            "question.answered",
            question_id=question_id,
            status=status,
        )
        await _mark_question_answered(
            question_id=question_id,
            answer_value=answer_value,
            answer_note=answer_note,
            status=status,
        )

        # Optional: emit a follow-up observation so the agent trace shows
        # the answered event next to the original thought.
        try:
            from rova_agent.workflows.idempotency import write_observation
            from rova_agent.db import get_pool

            pool = await get_pool()
            async with pool.acquire() as conn:
                row = await conn.fetchrow(
                    "SELECT run_id FROM agent_questions WHERE id = $1::uuid",
                    question_id,
                )
            if row and row["run_id"]:
                await write_observation(
                    run_id=str(row["run_id"]),
                    stage="ask_user_answered",
                    idem_key=f"question:{question_id}:answered",
                    kind="outcome",
                    content={
                        "question_id": question_id,
                        "status": status,
                    },
                    output_json={
                        "answer_value": answer_value,
                        "answer_note": answer_note,
                    },
                )
        except Exception as exc:
            logger.warning(
                "question.answered.observation_failed",
                error=str(exc),
                question_id=question_id,
            )

        return {"question_id": question_id, "status": status}

    return [
        goal_activated_init,
        approval_decided_handler,
        outcome_observed_handler,
        question_answered_handler,
    ]


# ── Step body implementations ─────────────────────────────────────────────


async def _create_agent_run(payload: GoalActivatedData, run_id: str) -> None:
    """Insert the initial agent_runs row. Idempotent via ON CONFLICT DO NOTHING."""
    from rova_agent.workflows.state import AgentState, RunStatus
    from rova_agent.workflows.goal_loop import insert_agent_run
    import uuid as _uuid

    state = AgentState(
        run_id=_uuid.UUID(run_id),
        user_id=_uuid.UUID(payload.user_id),
        goal=str(payload.goal),
        params=payload.params,
        status=RunStatus.RUNNING,
        run_started_at=datetime.now(timezone.utc),
    )
    await insert_agent_run(state)
    logger.info("agent_run.created", run_id=run_id)


async def _mark_approval_queue(payload: ApprovalDecidedData) -> None:
    """Update the approval_queue row with the decision."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE approval_queue
            SET status = $1, decided_at = $2, decided_by = $3, rejection_reason = $4
            WHERE id = $5
            """,
            payload.decision,
            datetime.now(timezone.utc),
            payload.decided_by,
            payload.reason,
            payload.queue_id,
        )
    logger.info("approval_queue.marked", queue_id=payload.queue_id, decision=payload.decision)


async def _emit_execute_stage(run_id: str, decision: str) -> None:
    """Emit rova/goal.activated with stage=execute_action."""
    from rova_agent.db import get_pool

    # Fetch run to get goal type
    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT goal, user_id FROM agent_runs WHERE id = $1",
            run_id,
        )
    if not row:
        logger.warning("emit_execute_stage.run_not_found", run_id=run_id)
        return

    from rova_agent.workflows import get_inngest_client
    client = get_inngest_client()
    await client.send(
        inngest.Event(
            name="rova/goal.activated",
            id=f"{run_id}:execute_action:dispatch",
            data={
                "run_id": run_id,
                "user_id": str(row["user_id"]),
                "goal": row["goal"],
                "stage": "execute_action",
            },
        ),
    )


async def _mark_run_paused(run_id: str) -> None:
    """Update agent_runs status to paused."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            "UPDATE agent_runs SET status = 'paused', updated_at = $1 WHERE id = $2",
            datetime.now(timezone.utc),
            run_id,
        )
    logger.info("agent_run.paused", run_id=run_id)


async def _ingest_outcome(payload: OutcomeObservedData) -> None:
    """
    Store outcome in agent_observations and update AgentState.sent_actions.
    """
    from rova_agent.workflows.idempotency import write_observation
    from rova_agent.workflows.goal_loop import load_agent_state, persist_agent_state

    idem_key = f"{payload.run_id}:outcome:{payload.action_id}"

    await write_observation(
        run_id=payload.run_id,
        stage="outcome_observed",
        idem_key=idem_key,
        kind="outcome",
        content={
            "action_id": payload.action_id,
            "outcome_type": payload.outcome_type,
        },
        output_json=payload.platform_data,
    )

    # Update SentAction.outcome in AgentState
    try:
        state = await load_agent_state(payload.run_id)
        for sent_action in state.sent_actions:
            if sent_action.action_id == payload.action_id:
                sent_action.outcome = payload.outcome_type
                break
        await persist_agent_state(state)
    except Exception as exc:
        logger.warning("ingest_outcome.state_update_failed", error=str(exc))


async def _mark_question_answered(
    *,
    question_id: str,
    answer_value: str | None,
    answer_note: str | None,
    status: str,
) -> None:
    """Update agent_questions row with the user's answer.

    Idempotent: safe to re-fire. Leaves status='pending' rows unchanged
    when called with status='answered' after a later state change.
    """
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE agent_questions
               SET status       = $1,
                   answer_value = $2,
                   answer_note  = $3,
                   answered_at  = COALESCE(answered_at, now())
             WHERE id = $4::uuid
               AND status IN ('pending', $1)
            """,
            status,
            answer_value,
            answer_note,
            question_id,
        )
    logger.info(
        "agent_questions.marked",
        question_id=question_id,
        status=status,
    )


async def _emit_learn_stage(run_id: str) -> None:
    """Trigger the learn stage for the run."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT goal, user_id FROM agent_runs WHERE id = $1",
            run_id,
        )
    if not row:
        return

    from rova_agent.workflows import get_inngest_client
    client = get_inngest_client()
    await client.send(
        inngest.Event(
            name="rova/goal.activated",
            id=f"{run_id}:learn:outcome_triggered",
            data={
                "run_id": run_id,
                "user_id": str(row["user_id"]),
                "goal": row["goal"],
                "stage": "learn",
            },
        ),
    )
