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


def _demo_plan(kind: str) -> list[dict]:
    if kind == "personal":
        return [
            {"id": "n1", "agent": "researcher", "intent": "Research destination + flights",
             "depends_on": [], "status": "done"},
            {"id": "n2", "agent": "planner", "intent": "Build day-by-day itinerary",
             "depends_on": ["n1"], "status": "running"},
            {"id": "n3", "agent": "writer", "intent": "Compose copy-paste action cards",
             "depends_on": ["n2"], "status": "pending"},
        ]
    if kind == "career":
        return [
            {"id": "n1", "agent": "researcher", "intent": "Find job leads",
             "depends_on": [], "status": "running"},
            {"id": "n2", "agent": "writer", "intent": "Draft tailored cover letters",
             "depends_on": ["n1"], "status": "pending"},
        ]
    if kind == "social":
        return [
            {"id": "n1", "agent": "planner", "intent": "Design weekly content plan",
             "depends_on": [], "status": "running"},
            {"id": "n2", "agent": "writer", "intent": "Draft posts as cards",
             "depends_on": ["n1"], "status": "pending"},
        ]
    # ── Fleet CREATOR goal kinds (registered tools land in migration 039) ───
    if kind == "creator_setup":
        return [
            {"id": "n1", "agent": "writer", "intent": "Build brand voice profile from samples",
             "tool": "brand_voice_match",
             "depends_on": [], "status": "running"},
        ]
    if kind == "creator_compose":
        return [
            {"id": "n1", "agent": "writer", "intent": "Generate per-platform drafts",
             "tool": "post_compose",
             "depends_on": [], "status": "running"},
            {"id": "n2", "agent": "scorer", "intent": "Score and surface top draft",
             "tool": "brand_voice_match",
             "depends_on": ["n1"], "status": "pending"},
        ]
    if kind == "creator_adapt_post":
        return [
            {"id": "n1", "agent": "researcher", "intent": "Search swipe file for similar pattern",
             "tool": "swipe_match",
             "depends_on": [], "status": "running"},
            {"id": "n2", "agent": "writer", "intent": "Adapt to user's voice",
             "tool": "post_compose",
             "depends_on": ["n1"], "status": "pending"},
        ]
    if kind == "creator_schedule_post":
        return [
            {"id": "n1", "agent": "executor", "intent": "Persist scheduled_at and emit Inngest schedule event",
             "tool": "post_publish",
             "depends_on": [], "status": "running"},
        ]
    # ── Fleet CAREER goal kind ──────────────────────────────────────────────
    if kind == "portal_scan":
        return [
            {"id": "n1", "agent": "researcher", "intent": "Hit each enabled company's API/portal",
             "tool": "portals_scan",
             "depends_on": [], "status": "running"},
            {"id": "n2", "agent": "executor", "intent": "Dedupe and persist new jobs rows",
             "tool": "portals_scan",
             "depends_on": ["n1"], "status": "pending"},
        ]
    return [{"id": "n1", "agent": "executor", "intent": "Generic kickoff",
             "depends_on": [], "status": "running"}]


def _demo_card_body(goal_prompt: str, required_values: dict) -> str:
    rv = " | ".join(f"{k}={v}" for k, v in (required_values or {}).items()) or "no inputs"
    return (
        f"DEMO ACTION CARD\n"
        f"Goal: {goal_prompt}\n"
        f"Inputs: {rv}\n\n"
        f"Step 1: Open your preferred booking site for the destination.\n"
        f"Step 2: Paste the dates and budget shown above into the search.\n"
        f"Step 3: Save 2-3 candidate options and click 'I did it' below.\n\n"
        f"(This is a synthetic demo card emitted by the start route while the "
        f"LangGraph activation consumer is still pending wire-up.)"
    )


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
        # Ensure dev profile exists (FK target). No-op on any unique conflict
        # (id OR email) — the email is namespaced by user_id so multiple dev
        # profiles can coexist without colliding on the email unique key.
        await conn.execute(
            """
            INSERT INTO profiles (id, email, full_name)
            VALUES ($1::uuid, $2, $3)
            ON CONFLICT DO NOTHING
            """,
            req.user_id, f"dev-{req.user_id}@local", "Dev User",
        )
        await conn.execute(
            """
            INSERT INTO agent_runs
              (id, user_id, goal_type, goal, status, current_node_id,
               current_thought, wait_reason, prereq_spec, goal_metric,
               state, plan, started_at, created_at, updated_at)
            VALUES
              ($1::uuid, $2::uuid, 'user_defined', $3, 'running', 'intake',
               $4, 'none', $5::jsonb, '{}'::jsonb,
               $6::jsonb, $7::jsonb, now(), now(), now())
            """,
            run_id, req.user_id, req.goal_prompt,
            f"Goal received: {req.goal_prompt[:140]}",
            json.dumps({"required": list(req.required_values.keys())}),
            json.dumps({"goal_kind": req.goal_kind,
                         "required_values": req.required_values}),
            json.dumps(_demo_plan(req.goal_kind)),
        )
        # Demo-mode card seed (gated): insert a single copy_paste_card so the
        # cards UI has something to render before the LangGraph runtime is wired.
        import os as _os
        if _os.getenv("ROVA_DEMO_MODE", "1") == "1":
            card_body = _demo_card_body(req.goal_prompt, req.required_values)
            await conn.execute(
                """
                INSERT INTO approval_queue
                  (user_id, run_id, action_type, status, draft_content, platform,
                   reasoning, action_payload, card_title, instructions_card,
                   confirm_action_card)
                VALUES
                  ($1::uuid, $2::uuid, 'copy_paste_card', 'pending', $3, 'manual',
                   $4, '{}'::jsonb, $5, $6, NULL)
                """,
                req.user_id, run_id, card_body,
                "Demo seed: synthesised so the UI renders end-to-end while the "
                "LangGraph activation event consumer is still being wired.",
                f"Step 1 — {req.goal_kind.title()} kickoff",
                "Open the destination, paste the body, then click 'I did it'.",
            )
    # Best-effort: emit goal.activated; non-blocking on failure
    try:
        import inngest
        from rova_agent.inngest_client import get_client
        client = get_client()
        await client.send(inngest.Event(
            name="rova/goal.activated",
            data={"run_id": run_id, "user_id": req.user_id,
                  "goal": req.goal_prompt, "params": req.required_values},
        ))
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
                   COALESCE(state->>'goal_kind', 'other') AS goal_kind,
                   COALESCE(created_at, started_at) AS created_at, updated_at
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
                   COALESCE(plan, '[]'::jsonb) AS plan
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
    if not isinstance(plan_raw, list):
        plan_raw = []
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
