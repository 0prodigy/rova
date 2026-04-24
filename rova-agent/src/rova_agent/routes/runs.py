"""
POST /runs          — Create and dispatch a new agent run (any goal type).
GET  /runs/{run_id} — Fetch run status + last 20 observations.
POST /runs/{run_id}/tick — Manually trigger one tick (dev/testing).
POST /runs/{run_id}/resume — Resume a paused run after approval.
POST /runs/recover  — Check for pending runs and process them (bootup recovery).
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, Field

import structlog

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/runs", tags=["runs"])


class RunRequest(BaseModel):
    goal: str = Field(..., description="Goal type (any string)")
    user_id: str = Field(..., description="Rova user UUID")
    run_id: str | None = Field(default=None, description="Pre-assigned run_id (from Next.js)")
    goal_description: str = Field(default="", description="Human description of the goal")
    platforms: list[str] = Field(default_factory=list)
    target_value: float | None = None
    target_timeframe: str = "30 days"
    params: dict = Field(default_factory=dict, description="Goal-specific parameters")


class RunResponse(BaseModel):
    run_id: str
    status: str
    goal: str
    user_id: str


class RunDetail(RunResponse):
    tick: int = 0
    observations: list[dict[str, Any]] = Field(default_factory=list)
    status_summary: str | None = None
    created_at: str | None = None
    updated_at: str | None = None


class ResumeRequest(BaseModel):
    queue_id: str
    decision: Literal["approved", "rejected"]
    reason: str | None = None


@router.post("", response_model=RunResponse, status_code=status.HTTP_202_ACCEPTED)
async def create_run(request: Request, body: RunRequest) -> RunResponse:
    """Create a run and immediately trigger the first tick."""
    from rova_agent.db import get_pool

    run_id = body.run_id or str(uuid.uuid4())
    now = datetime.now(timezone.utc)

    # Merge all params into state
    state = {
        "run_id": run_id,
        "user_id": body.user_id,
        "goal": body.goal,
        "goal_description": body.goal_description or body.params.get("goal_description", ""),
        "platforms": body.platforms or body.params.get("platforms", []),
        "target_value": body.target_value,
        "target_timeframe": body.target_timeframe,
        "params": body.params,
        "status": "running",
        "tick": 0,
        "directives": [],
        "status_summary": "",
        "generated_posts": [],
        "pending_actions": [],
    }

    try:
        pool = await get_pool()
        async with pool.acquire() as conn:
            # Check if run already exists
            existing = await conn.fetchrow("SELECT id, status FROM agent_runs WHERE id = $1", run_id)
            if existing:
                logger.info("create_run.exists", run_id=run_id, status=existing["status"])
            else:
                await conn.execute(
                    """
                    INSERT INTO agent_runs (id, user_id, goal, status, state_json, created_at, updated_at)
                    VALUES ($1, $2, $3, $4, $5, $6, $6)
                    ON CONFLICT (id) DO NOTHING
                    """,
                    run_id, body.user_id, body.goal, "running",
                    json.dumps(state), now,
                )
    except Exception as exc:
        logger.error("create_run.db_failed", run_id=run_id, error=str(exc))
        raise HTTPException(status_code=500, detail=f"DB error: {exc}")

    # Trigger first tick immediately (don't rely on Inngest in dev)
    import asyncio
    asyncio.create_task(_run_tick_safe(run_id))

    logger.info("run.created", run_id=run_id, goal=body.goal)
    return RunResponse(run_id=run_id, status="running", goal=body.goal, user_id=body.user_id)


@router.get("/list")
async def list_runs() -> list[RunResponse]:
    """List all runs."""
    from rova_agent.db import get_pool
    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch("SELECT id, user_id, goal, status, created_at FROM agent_runs ORDER BY created_at DESC")
    # convert run id and user id to uuid 
    runs = []
    for row in rows:
        runs.append(RunResponse(run_id=str(row["id"]), status=row["status"], goal=row["goal"], user_id=str(row["user_id"])))
    return runs

@router.post("/{run_id}/tick")
async def trigger_tick(run_id: str):
    """Manually trigger one tick for a run. Used for dev/testing."""
    import asyncio
    asyncio.create_task(_run_tick_safe(run_id))
    return {"ok": True, "run_id": run_id, "note": "Tick dispatched"}


@router.post("/recover")
async def recover_pending_runs():
    """Check for runs with status='running' and tick=0, trigger their first tick."""
    from rova_agent.db import get_pool
    import asyncio

    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            "SELECT id FROM agent_runs WHERE status = 'running' ORDER BY created_at DESC LIMIT 20"
        )

    dispatched = []
    for row in rows:
        rid = str(row["id"])
        asyncio.create_task(_run_tick_safe(rid))
        dispatched.append(rid)

    logger.info("recover.dispatched", count=len(dispatched))
    return {"ok": True, "dispatched": dispatched}


async def _run_tick_safe(run_id: str):
    """Run one tick of the generic goal engine, catching all errors."""
    try:
        from rova_agent.workflows.generic_goal import run_generic_tick
        await run_generic_tick(run_id)
    except Exception as exc:
        logger.error("tick.failed", run_id=run_id, error=str(exc), exc_info=True)
        # Mark run as error
        try:
            from rova_agent.db import get_pool
            pool = await get_pool()
            async with pool.acquire() as conn:
                await conn.execute(
                    "UPDATE agent_runs SET status = 'error', status_summary = $2 WHERE id = $1",
                    run_id, f"Tick failed: {str(exc)[:200]}",
                )
        except Exception:
            pass


@router.get("/{run_id}", response_model=RunDetail)
async def get_run(run_id: str) -> RunDetail:
    """Fetch agent run status + last 20 observations."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        run_row = await conn.fetchrow(
            "SELECT id, user_id, goal, status, state_json, status_summary, created_at, updated_at FROM agent_runs WHERE id = $1",
            run_id,
        )
        if run_row is None:
            raise HTTPException(status_code=404, detail=f"Run {run_id} not found.")

        obs_rows = await conn.fetch(
            """
            SELECT stage, kind, content_json, output_json, observed_at
            FROM agent_observations
            WHERE run_id = $1
            ORDER BY observed_at DESC
            LIMIT 20
            """,
            run_id,
        )

    state_data: dict = {}
    try:
        raw = run_row["state_json"]
        state_data = json.loads(raw) if isinstance(raw, str) else dict(raw) if raw else {}
    except Exception:
        pass

    observations = [
        {
            "stage": r["stage"],
            "kind": r["kind"],
            "content": json.loads(r["content_json"]) if r["content_json"] else {},
            "output": json.loads(r["output_json"]) if r["output_json"] else {},
            "observed_at": r["observed_at"].isoformat() if r["observed_at"] else None,
        }
        for r in obs_rows
    ]

    return RunDetail(
        run_id=str(run_row["id"]),
        status=run_row["status"],
        goal=run_row["goal"] or state_data.get("goal", ""),
        user_id=str(run_row["user_id"]),
        tick=state_data.get("tick", 0),
        observations=observations,
        status_summary=run_row.get("status_summary"),
        created_at=run_row["created_at"].isoformat() if run_row["created_at"] else None,
        updated_at=run_row["updated_at"].isoformat() if run_row["updated_at"] else None,
    )


@router.post("/{run_id}/resume", response_model=RunResponse, status_code=status.HTTP_202_ACCEPTED)
async def resume_run(run_id: str, body: ResumeRequest) -> RunResponse:
    """Resume a run after approval decision."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        run_row = await conn.fetchrow("SELECT user_id, goal FROM agent_runs WHERE id = $1", run_id)
    if run_row is None:
        raise HTTPException(status_code=404, detail=f"Run {run_id} not found.")

    user_id = str(run_row["user_id"])
    goal = run_row["goal"]

    # Trigger next tick
    import asyncio
    asyncio.create_task(_run_tick_safe(run_id))

    return RunResponse(run_id=run_id, status="running", goal=goal, user_id=user_id)
