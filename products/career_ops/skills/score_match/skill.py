"""
products/career_ops — score-match skill.

Phase 1 Slice 1c: per-job LLM match scoring (resume vs JD), persists to
ext_career_ops.matches with a 0..100 numeric score + short markdown
rationale.
"""

from __future__ import annotations

import json
from typing import Any

import structlog
from pydantic import BaseModel, Field, ValidationError

from products.career_ops.product import PRODUCT
from system.db import acquire, query
from system.llm import llm_chat

logger = structlog.get_logger(__name__)


class MatchScore(BaseModel):
    score: int = Field(ge=0, le=100)
    rationale_md: str = Field(min_length=1)


_SYSTEM_PROMPT = (
    "You are a career counsellor scoring how well a candidate's resume "
    "fits a specific job description. Output JSON with shape {\"score\": "
    "int 0..100, \"rationale_md\": str}. The score must reflect "
    "skills overlap, seniority alignment, and relevance of past work. "
    "Rationale is 2-4 short bullet points in markdown. JSON only."
)


def _user_prompt(resume_profile: dict[str, Any], job: dict[str, Any]) -> str:
    profile_json = json.dumps(resume_profile, ensure_ascii=False)[:6000]
    desc = (job.get("description_md") or "")[:6000]
    return (
        "=== CANDIDATE PROFILE (JSON) ===\n"
        f"{profile_json}\n\n"
        "=== JOB ===\n"
        f"Title: {job.get('title')}\n"
        f"Company: {job.get('company')}\n"
        f"Location: {job.get('location')}\n"
        f"URL: {job.get('url')}\n\n"
        "=== JOB DESCRIPTION ===\n"
        f"{desc}\n\n"
        "Return JSON only."
    )


async def _score_one(
    *,
    resume_profile: dict[str, Any],
    job: dict[str, Any],
    run_id: str,
    user_id: str,
    model_role: str,
) -> MatchScore:
    messages = [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {"role": "user", "content": _user_prompt(resume_profile, job)},
    ]
    raw = await llm_chat(
        PRODUCT,
        run_id=run_id,
        user_id=user_id,
        role=model_role,
        messages=messages,
        max_tokens=512,
        temperature=0.2,
        response_format={"type": "json_object"},
    )
    data = json.loads(raw)
    return MatchScore.model_validate(data)


async def run(inputs: dict[str, Any]) -> dict[str, Any]:
    """
    Args:
      inputs.run_id:              public.agent_runs.id
      inputs.user_id:              public.profiles.id
      inputs.career_ops_run_id:    ext_career_ops.runs.id
      inputs.resume_profile:       parsed_json from resumes
      inputs.job_ids?:             subset; default all jobs for the run
      inputs.model_role:           default 'rova-exec'

    Returns:
      {"matches_count": int, "mean_score": float}
    """
    run_id = inputs["run_id"]
    user_id = inputs["user_id"]
    career_ops_run_id = inputs["career_ops_run_id"]
    resume_profile = inputs["resume_profile"]
    job_ids: list[str] | None = inputs.get("job_ids")
    model_role = inputs.get("model_role", "rova-exec")

    if job_ids:
        jobs = await query(
            PRODUCT,
            """
            SELECT id, title, company, location, url, description_md
              FROM {schema}.jobs
             WHERE run_id = $1::uuid AND id = ANY($2::uuid[])
            """,
            career_ops_run_id,
            job_ids,
        )
    else:
        jobs = await query(
            PRODUCT,
            """
            SELECT id, title, company, location, url, description_md
              FROM {schema}.jobs
             WHERE run_id = $1::uuid
            """,
            career_ops_run_id,
        )

    if not jobs:
        return {"matches_count": 0, "mean_score": 0.0}

    scores: list[int] = []
    for j in jobs:
        job = dict(j)
        try:
            ms = await _score_one(
                resume_profile=resume_profile,
                job=job,
                run_id=run_id,
                user_id=user_id,
                model_role=model_role,
            )
        except (json.JSONDecodeError, ValidationError) as exc:
            logger.warning(
                "score_match.parse_failed",
                job_id=str(job["id"]),
                err=str(exc)[:200],
            )
            continue

        async with acquire(PRODUCT) as conn:
            await conn.execute(
                f"""
                INSERT INTO {PRODUCT.ext_schema}.matches
                  (run_id, job_id, score, rationale_md)
                VALUES ($1::uuid, $2::uuid, $3, $4)
                """,
                career_ops_run_id,
                str(job["id"]),
                ms.score,
                ms.rationale_md,
            )
        scores.append(ms.score)
        logger.info(
            "score_match.scored",
            job_id=str(job["id"]),
            score=ms.score,
            scored_so_far=len(scores),
        )

    mean = sum(scores) / len(scores) if scores else 0.0
    return {"matches_count": len(scores), "mean_score": round(mean, 2)}
