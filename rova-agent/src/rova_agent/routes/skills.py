"""
Skills API — Wave C7 wiring of skill_library rows.

Routes:
  GET /api/skills?user_id=... → {skills: [...]}

Returns the user's generated + (cross-user) promoted skills.
"""
from __future__ import annotations

from datetime import datetime

import structlog
from fastapi import APIRouter, Query
from pydantic import BaseModel

from rova_agent.db import get_pool

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/api", tags=["skills"])


class SkillOut(BaseModel):
    id: str
    title: str
    description: str
    goal_type: str
    status: str
    scope: str
    last_used_at: datetime
    success_count: int
    failure_count: int


class SkillsResponse(BaseModel):
    skills: list[SkillOut]


@router.get("/skills", response_model=SkillsResponse)
async def list_skills(user_id: str = Query(..., min_length=8)) -> SkillsResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT id, title, description, goal_type,
                   status::text AS status, scope::text AS scope,
                   last_used_at, success_count, failure_count
            FROM skill_library
            WHERE user_id = $1::uuid
            ORDER BY last_used_at DESC
            LIMIT 200
            """,
            user_id,
        )
    skills = [
        SkillOut(
            id=str(r["id"]),
            title=r["title"],
            description=r["description"],
            goal_type=r["goal_type"],
            status=r["status"],
            scope=r["scope"],
            last_used_at=r["last_used_at"],
            success_count=r["success_count"],
            failure_count=r["failure_count"],
        )
        for r in rows
    ]
    return SkillsResponse(skills=skills)
