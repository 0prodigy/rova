"""
POST /goal — Create agent run and trigger Inngest smoke-goal event.

Contract (from brief §96):
    Request:  {user_id: str, prompt: str}
    Response: {run_id: str}

Creates an agent_runs row, fires "goal.submitted" Inngest event,
and returns immediately. The graph executes asynchronously.
One OTel span per request (auto via FastAPI instrumentation).
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

import structlog
from fastapi import APIRouter, Request, HTTPException
from pydantic import BaseModel

from rova_agent.db import get_pool

logger = structlog.get_logger(__name__)

router = APIRouter()


class GoalRequest(BaseModel):
    user_id: str
    prompt: str


class GoalResponse(BaseModel):
    run_id: str


@router.post("/goal", response_model=GoalResponse, tags=["agent"])
async def submit_goal(req: GoalRequest, request: Request) -> GoalResponse:
    """
    Submit a goal for async agent execution.

    Creates an agent_runs row, then fires an Inngest "goal.submitted" event
    which triggers the LangGraph workflow. Returns immediately with run_id.
    """
    run_id = str(uuid.uuid4())
    user_id = req.user_id
    prompt = req.prompt

    # 1. Create agent_runs row
    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO agent_runs
              (id, user_id, goal_type, goal, status, current_node_id, current_thought,
               wait_reason, prereq_spec, goal_metric, created_at, updated_at)
            VALUES
              ($1::uuid, $2::uuid, 'user_defined', $3, 'running', 'plan',
               'Smoke goal submitted — awaiting graph execution.',
               'none', '{}', '{}', $4, $4)
            """,
            run_id,
            user_id,
            prompt,
            datetime.now(timezone.utc),
        )

    logger.info("goal.created", run_id=run_id, user_id=user_id)

    # 2. Fire Inngest event
    inngest_client = request.app.state.inngest_client
    try:
        await inngest_client.send(
            inngest.Event(
                name="goal.submitted",
                data={"run_id": run_id, "user_id": user_id, "prompt": prompt},
            )
        )
        logger.info("goal.event_sent", run_id=run_id, event_name="goal.submitted")
    except Exception as exc:
        logger.error("goal.event_send_failed", run_id=run_id, error=str(exc))
        # Don't fail the request — the run row exists; caller can poll or retry
        # (capability doctrine: loud failure logged, but don't block the response)

    return GoalResponse(run_id=run_id)


# Lazy import inside function to avoid circular on startup
import inngest  # noqa: E402
