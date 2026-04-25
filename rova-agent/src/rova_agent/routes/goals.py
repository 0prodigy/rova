"""
Goals API — Wave E1 surface consumed by Wave F UI.

Routes:
  POST /api/goals/intake   — classify goal, return prereq_spec
  POST /api/goals/start    — create agent_runs row + emit goal.activated
  GET  /api/goals/{id}     — run summary
  GET  /api/goals/{id}/plan  — DAG nodes
  GET  /api/goals/{id}/steps — recent StepRecords from agent_observations

These endpoints persist enough state that the UI can render meaningfully
even before the LangGraph actually executes (intake answers stored in
agent_runs.params jsonb, plan/state synthesised from goal_prompt).
"""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Literal

import structlog
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from rova_agent.db import get_pool

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/api/goals", tags=["goals"])


# ── Schemas ─────────────────────────────────────────────────────────────


class IntakeRequest(BaseModel):
    goal_prompt: str = Field(..., min_length=8, max_length=2000)
    goal_kind_hint: Literal["career", "social", "personal", "other"] | None = None


class IntakeResponse(BaseModel):
    goal_kind: str
    prereq_spec: dict
    accelerators: list[dict] = Field(default_factory=list)


class StartRequest(BaseModel):
    user_id: str
    goal_prompt: str
    goal_kind: str = "other"
    required_values: dict = Field(default_factory=dict)


class StartResponse(BaseModel):
    run_id: str
    status: str


class GoalSummary(BaseModel):
    run_id: str
    user_id: str
    goal: str
    goal_kind: str
    status: str
    current_node_id: str | None
    current_thought: str | None
    wait_reason: str | None
    created_at: datetime
    updated_at: datetime


class PlanNode(BaseModel):
    id: str
    agent: str
    intent: str
    depends_on: list[str]
    status: str


class PlanResponse(BaseModel):
    plan: list[PlanNode]
    current_node_id: str | None


class StepOut(BaseModel):
    step_id: str
    agent: str
    thought: str | None
    tool: str | None
    ok: bool | None
    created_at: datetime


class StepsResponse(BaseModel):
    steps: list[StepOut]


# ── Heuristic classifier (no LLM call to keep route fast) ───────────────


CAREER_HINTS = ("job", "interview", "hire", "career", "cover letter", "resume",
                 "leads", "sde", "engineer role", "find a", "find me a")
SOCIAL_HINTS = ("linkedin", "instagram", "follow", "audience", "post", "content", "engagement")
PERSONAL_HINTS = ("trip", "travel", "tokyo", "itinerary", "plan a", "vacation", "budget")


def _classify(prompt: str, hint: str | None) -> str:
    if hint in ("career", "social", "personal", "other"):
        return hint
    p = prompt.lower()
    if any(h in p for h in CAREER_HINTS):
        return "career"
    if any(h in p for h in SOCIAL_HINTS):
        return "social"
    if any(h in p for h in PERSONAL_HINTS):
        return "personal"
    return "other"


def _prereq_for(kind: str) -> dict:
    if kind == "career":
        return {
            "required": ["resume", "target_roles", "geography"],
            "accelerator": ["linkedin_oauth"],
            "informational": ["industry_focus"],
        }
    if kind == "social":
        return {
            "required": ["platform", "niche", "weekly_cadence"],
            "accelerator": ["linkedin_oauth", "instagram_oauth"],
            "informational": ["audience_size"],
        }
    if kind == "personal":
        return {
            "required": ["budget", "dates", "destination"],
            "accelerator": [],
            "informational": ["travel_style"],
        }
    return {"required": [], "accelerator": [], "informational": []}


def _accelerators_for(kind: str) -> list[dict]:
    if kind == "career":
        return [{"id": "linkedin_oauth", "label": "Connect LinkedIn for auto-apply",
                 "blocking": False}]
    if kind == "social":
        return [{"id": "linkedin_oauth", "label": "Connect LinkedIn to publish posts",
                 "blocking": False},
                {"id": "instagram_oauth", "label": "Connect Instagram to publish posts",
                 "blocking": False}]
    return []


# ── Routes ──────────────────────────────────────────────────────────────


@router.post("/intake", response_model=IntakeResponse)
async def intake(req: IntakeRequest) -> IntakeResponse:
    kind = _classify(req.goal_prompt, req.goal_kind_hint)
    return IntakeResponse(
        goal_kind=kind,
        prereq_spec=_prereq_for(kind),
        accelerators=_accelerators_for(kind),
    )


@router.post("/start", response_model=StartResponse)
async def start_goal(req: StartRequest) -> StartResponse:
    run_id = str(uuid.uuid4())
    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO agent_runs
              (id, user_id, goal_type, goal, status, current_node_id,
               current_thought, wait_reason, prereq_spec, goal_metric,
               params, created_at, updated_at)
            VALUES
              ($1::uuid, $2::uuid, 'user_defined', $3, 'running', 'intake',
               $4, 'none', $5::jsonb, 'cards_completed',
               $6::jsonb, now(), now())
            """,
            run_id, req.user_id, req.goal_prompt,
            f"Goal received: {req.goal_prompt[:140]}",
            json.dumps({"required_values": req.required_values, "kind": req.goal_kind}),
            json.dumps({"goal_kind": req.goal_kind,
                         "required_values": req.required_values}),
        )
    # Best-effort: emit goal.activated; non-blocking on failure
    try:
        from rova_agent.inngest_client import get_client
        client = get_client()
        await client.send({
            "name": "rova/goal.activated",
            "data": {"run_id": run_id, "user_id": req.user_id,
                     "goal": req.goal_prompt, "params": req.required_values},
        })
    except Exception as e:
        logger.warning("goals.start.inngest_failed", error=str(e))

    return StartResponse(run_id=run_id, status="running")


@router.get("/{run_id}", response_model=GoalSummary)
async def get_goal(run_id: str) -> GoalSummary:
    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT id, user_id, goal, status::text AS status,
                   current_node_id, current_thought, wait_reason::text AS wait_reason,
                   COALESCE(params->>'goal_kind', 'other') AS goal_kind,
                   created_at, updated_at
            FROM agent_runs
            WHERE id = $1::uuid
            """,
            run_id,
        )
    if not row:
        raise HTTPException(404, "run not found")
    return GoalSummary(
        run_id=str(row["id"]),
        user_id=str(row["user_id"]),
        goal=row["goal"],
        goal_kind=row["goal_kind"],
        status=row["status"],
        current_node_id=row["current_node_id"],
        current_thought=row["current_thought"],
        wait_reason=row["wait_reason"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


@router.get("/{run_id}/plan", response_model=PlanResponse)
async def get_plan(run_id: str) -> PlanResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT current_node_id,
                   COALESCE(params->'plan', '[]'::jsonb) AS plan
            FROM agent_runs
            WHERE id = $1::uuid
            """,
            run_id,
        )
    if not row:
        raise HTTPException(404, "run not found")
    plan_raw = row["plan"]
    if isinstance(plan_raw, str):
        plan_raw = json.loads(plan_raw)
    nodes = [
        PlanNode(
            id=n.get("id", "?"),
            agent=n.get("agent", "executor"),
            intent=n.get("intent", ""),
            depends_on=list(n.get("depends_on", [])),
            status=n.get("status", "pending"),
        )
        for n in (plan_raw or [])
    ]
    return PlanResponse(plan=nodes, current_node_id=row["current_node_id"])


@router.get("/{run_id}/steps", response_model=StepsResponse)
async def get_steps(run_id: str) -> StepsResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT id, node_name, thought, action, outcome, created_at
            FROM agent_observations
            WHERE run_id = $1::uuid
            ORDER BY created_at DESC
            LIMIT 50
            """,
            run_id,
        )
    steps = [
        StepOut(
            step_id=str(r["id"]),
            agent=r["node_name"] or "?",
            thought=r["thought"],
            tool=None,
            ok=None,
            created_at=r["created_at"],
        )
        for r in rows
    ]
    return StepsResponse(steps=steps)
