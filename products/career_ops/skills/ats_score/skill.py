"""
products/career_ops — ats-score skill.

Phase 1 Slice 1c: score the most-recent tailored resume for a match
against the JD on a 0..100 ATS-friendliness scale + markdown rationale.
Persists to ext_career_ops.ats_scores.
"""

from __future__ import annotations

import json
from typing import Any

import structlog
from pydantic import BaseModel, Field, ValidationError

from products.career_ops.product import PRODUCT
from system.db import acquire, fetchrow
from system.llm import llm_chat

logger = structlog.get_logger(__name__)


class AtsResult(BaseModel):
    score: int = Field(ge=0, le=100)
    rationale_md: str = Field(min_length=1)


_SYSTEM_PROMPT = (
    "You are an ATS auditor. Score how well a candidate's tailored resume "
    "would pass an applicant tracking system targeting a specific job. "
    "Score 0..100 considering: keyword match against the JD, section "
    "structure (Summary, Skills, Experience, Education present), "
    "concrete metrics in bullets, and absence of red flags (templates, "
    "tables, graphics — though we don't see formatting here, look for "
    "structural cues). Output JSON only: {\"score\": int, "
    "\"rationale_md\": str}. Rationale is 3-5 short bullets."
)


def _user_prompt(resume_md: str, job: dict[str, Any]) -> str:
    desc = (job.get("description_md") or "")[:5000]
    md = resume_md[:8000]
    return (
        "=== TAILORED RESUME (markdown) ===\n"
        f"{md}\n\n"
        "=== TARGET JOB ===\n"
        f"Title: {job.get('title')}\n"
        f"Company: {job.get('company')}\n\n"
        f"=== JOB DESCRIPTION ===\n{desc}\n\n"
        "Return JSON only."
    )


async def run(inputs: dict[str, Any]) -> dict[str, Any]:
    """
    Args:
      inputs.run_id:    public.agent_runs.id
      inputs.user_id:   public.profiles.id
      inputs.match_id:  ext_career_ops.matches.id
      inputs.model_role: default 'rova-classify'

    Returns:
      {"ats_score": int, "rationale_md": str}
    """
    run_id = inputs["run_id"]
    user_id = inputs["user_id"]
    match_id = inputs["match_id"]
    model_role = inputs.get("model_role", "rova-classify")

    row = await fetchrow(
        PRODUCT,
        """
        SELECT tr.resume_md,
               j.title, j.company, j.location, j.url, j.description_md
          FROM {schema}.tailored_resumes tr
          JOIN {schema}.matches m ON m.id = tr.match_id
          JOIN {schema}.jobs j    ON j.id = m.job_id
         WHERE tr.match_id = $1::uuid
         ORDER BY tr.created_at DESC
         LIMIT 1
        """,
        match_id,
    )
    if not row:
        raise RuntimeError(f"ats-score: no tailored_resumes for match {match_id}")

    job = dict(row)
    resume_md = job.pop("resume_md")
    messages = [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {"role": "user", "content": _user_prompt(resume_md, job)},
    ]
    raw = await llm_chat(
        PRODUCT,
        run_id=run_id,
        user_id=user_id,
        role=model_role,
        messages=messages,
        max_tokens=512,
        temperature=0.1,
        response_format={"type": "json_object"},
    )
    try:
        data = json.loads(raw)
        result = AtsResult.model_validate(data)
    except (json.JSONDecodeError, ValidationError) as exc:
        raise RuntimeError(
            f"ats-score: failed to parse LLM output: {exc}; raw_head={raw[:200]!r}"
        ) from exc

    async with acquire(PRODUCT) as conn:
        await conn.execute(
            f"""
            INSERT INTO {PRODUCT.ext_schema}.ats_scores
              (match_id, score, rationale_md)
            VALUES ($1::uuid, $2, $3)
            """,
            match_id,
            result.score,
            result.rationale_md,
        )
    logger.info("ats_score.done", match_id=match_id, score=result.score)
    return {"ats_score": result.score, "rationale_md": result.rationale_md}
