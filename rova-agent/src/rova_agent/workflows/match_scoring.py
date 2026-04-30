"""
Inngest function for `rova/career.match_scoring` (Wave 2, W2-T3).

Trigger: POST to /api/jobright/match when job_count > 50.

Payload:
    user_id    : str   — the user whose resume to score against
    resume_id  : str   — explicit resume UUID
    job_ids    : list[str] | None — if provided, score only these; else score all
                                    unscored jobs for the user (up to MAX_JOBS_TOTAL)

Processing:
  - Jobs are fetched in BATCH_SIZE=50 chunks from the `jobs` table.
  - Unscored filter: LEFT JOIN match_scores WHERE ms.id IS NULL, keyed on
    (resume_id, job_id). Re-scoring a specific job_ids list bypasses this filter.
  - Each batch is checkpointed by Inngest via step.run("score-batch-N").
    A crash mid-run restarts only the next un-checkpointed batch.
  - LLM calls use rova_agent.llm.llm_chat (LiteLLM proxy, rova-classify role).
  - Results are upserted into match_scores and score_runs/score_dimensions.
  - Progress rows are inserted into agent_observations (kind='match_scoring.batch_complete').
  - On completion: emits rova/career.match_scoring.complete AND inserts an
    operator_alerts row.
"""
from __future__ import annotations

import json
import math
import uuid
from typing import Any

import inngest
import structlog

logger = structlog.get_logger(__name__)

BATCH_SIZE = 50
MAX_JOBS_TOTAL = 5000
LLM_CONCURRENCY = 5  # in-flight LLM calls per batch
JD_TRUNCATE = 4000
RESUME_TRUNCATE = 4000

# career_v1 rubric — mirrors app/src/lib/scoring/index.ts CAREER_V1 exactly.
# Weights must sum to 1.0 (±0.01).
CAREER_V1_DIMS = [
    {"key": "role_match",               "weight": 0.16, "label": "Role match",               "description": "How closely the JD title and scope match the candidate's target roles."},
    {"key": "skill_alignment",          "weight": 0.16, "label": "Skill alignment",           "description": "Overlap between JD must-haves and the candidate's resume skills."},
    {"key": "level_strategy",           "weight": 0.10, "label": "Level strategy",            "description": "Seniority fit: years of experience vs JD requirement (over/under-leveled penalised)."},
    {"key": "comp_research",            "weight": 0.12, "label": "Compensation fit",          "description": "Posted (or inferred) comp band vs candidate's expectations."},
    {"key": "team_company_fit",         "weight": 0.08, "label": "Team & company fit",        "description": "Industry, stage, team size — pattern match against past roles the candidate liked."},
    {"key": "mission_alignment",        "weight": 0.06, "label": "Mission alignment",         "description": "Alignment with the candidate's stated values / problem domains."},
    {"key": "growth_potential",         "weight": 0.08, "label": "Growth potential",          "description": "Ladder visibility, scope of ownership, learning trajectory."},
    {"key": "location_visa_fit",        "weight": 0.10, "label": "Location & visa fit",       "description": "Remote/hybrid/onsite + work-authorisation match."},
    {"key": "interview_prep_readiness", "weight": 0.06, "label": "Interview prep readiness",  "description": "How prepared the candidate is for this company's loop (STAR coverage, system design)."},
    {"key": "application_priority",     "weight": 0.08, "label": "Application priority",      "description": "Time-to-apply pressure: posting age, volume of applicants, recruiter responsiveness."},
]


# ── Scoring helpers (mirrors app/src/lib/scoring) ───────────────────────────


def _grade(score: float) -> str:
    if score >= 4.5: return "A"
    if score >= 3.5: return "B"
    if score >= 2.5: return "C"
    if score >= 1.5: return "D"
    return "F"


def _compute_overall(dim_scores: dict[str, float]) -> float:
    total = 0.0
    for d in CAREER_V1_DIMS:
        total += dim_scores.get(d["key"], 2.5) * d["weight"]
    return round(total * 100) / 100


def _build_prompt(resume_text: str, job: dict) -> str:
    dims_list = "\n".join(
        f"  - {d['key']}: {d['label']}. {d['description']}"
        for d in CAREER_V1_DIMS
    )
    return "\n".join([
        "You are a career-fit scorer. Given a candidate resume and a job description,",
        "produce a JSON object scoring each of the 10 dimensions on a 0-5 scale where",
        "0=no signal, 2.5=neutral, 5=ideal. Provide a one-sentence rationale per dim.",
        "",
        "Dimensions:",
        dims_list,
        "",
        "Return STRICT JSON, no prose, no markdown fences:",
        '{ "<dim_key>": { "score": <0..5>, "rationale": "<short>" }, ... }',
        "",
        "RESUME:",
        (resume_text or "(empty)")[:RESUME_TRUNCATE],
        "",
        f"JOB: {job.get('title', '')} @ {job.get('company', '')}",
        "JD:",
        (job.get("jd") or "(empty)")[:JD_TRUNCATE],
    ])


def _extract_json(raw: str) -> dict | None:
    text = raw.strip()
    fence = text.find("```")
    if fence != -1:
        end_fence = text.find("```", fence + 3)
        if end_fence != -1:
            text = text[fence + 3:end_fence].strip()
            if text.startswith("json"):
                text = text[4:].strip()
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return None
    try:
        return json.loads(text[start:end + 1])
    except Exception:
        return None


def _coerce_scores(parsed: dict) -> tuple[dict[str, float], dict[str, str]]:
    scores: dict[str, float] = {}
    rationales: dict[str, str] = {}
    for d in CAREER_V1_DIMS:
        entry = parsed.get(d["key"], {})
        if isinstance(entry, (int, float)):
            s = float(entry)
        elif isinstance(entry, dict):
            s = float(entry.get("score", 2.5))
        else:
            s = 2.5
        s = max(0.0, min(5.0, s))
        if not math.isfinite(s):
            s = 2.5
        scores[d["key"]] = s
        if isinstance(entry, dict):
            rationales[d["key"]] = str(entry.get("rationale", ""))
    return scores, rationales


def _fallback_scores() -> tuple[dict[str, float], dict[str, str]]:
    scores = {d["key"]: 2.5 for d in CAREER_V1_DIMS}
    rationales = {d["key"]: "LLM response unparseable; default neutral score applied." for d in CAREER_V1_DIMS}
    return scores, rationales


# ── DB helpers ───────────────────────────────────────────────────────────────


async def _fetch_resume(conn, resume_id: str) -> dict | None:
    row = await conn.fetchrow(
        "SELECT id::text AS id, raw_text FROM public.user_resumes WHERE id = $1::uuid",
        resume_id,
    )
    return dict(row) if row else None


async def _fetch_unscored_jobs(conn, resume_id: str, limit: int, offset: int) -> list[dict]:
    """Fetch jobs the user has not yet scored for this resume."""
    rows = await conn.fetch(
        """
        SELECT j.id::text AS id, j.title, j.company, j.location, j.jd
          FROM public.jobs j
          LEFT JOIN public.match_scores ms
            ON ms.job_id = j.id AND ms.resume_id = $1::uuid
         WHERE ms.id IS NULL
         ORDER BY j.posted_at DESC NULLS LAST
         LIMIT $2 OFFSET $3
        """,
        resume_id, limit, offset,
    )
    return [dict(r) for r in rows]


async def _fetch_jobs_by_ids(conn, job_ids: list[str]) -> list[dict]:
    rows = await conn.fetch(
        """
        SELECT id::text AS id, title, company, location, jd
          FROM public.jobs
         WHERE id = ANY($1::uuid[])
        """,
        job_ids,
    )
    return [dict(r) for r in rows]


async def _count_unscored(conn, resume_id: str) -> int:
    return await conn.fetchval(
        """
        SELECT count(*)
          FROM public.jobs j
          LEFT JOIN public.match_scores ms
            ON ms.job_id = j.id AND ms.resume_id = $1::uuid
         WHERE ms.id IS NULL
        """,
        resume_id,
    )


async def _upsert_score_run(conn, user_id: str, job_id: str, rubric_version: str,
                             overall_score: float, grade: str) -> str:
    row = await conn.fetchrow(
        """
        INSERT INTO public.score_runs
            (user_id, product, subject_type, subject_id, rubric_version,
             overall_score, overall_grade)
        VALUES ($1::uuid, 'career', 'job', $2::uuid, $3, $4, $5)
        ON CONFLICT (user_id, product, subject_type, subject_id, rubric_version)
        DO UPDATE SET overall_score = EXCLUDED.overall_score,
                      overall_grade = EXCLUDED.overall_grade
        RETURNING id::text
        """,
        user_id, job_id, rubric_version, overall_score, grade,
    )
    return row["id"]


async def _insert_dimensions(conn, score_run_id: str, dim_scores: dict[str, float],
                              rationales: dict[str, str]) -> None:
    await conn.execute(
        "DELETE FROM public.score_dimensions WHERE score_run_id = $1::uuid",
        score_run_id,
    )
    rows = [
        (score_run_id, d["key"], d["weight"],
         dim_scores.get(d["key"], 2.5),
         dim_scores.get(d["key"], 2.5) * d["weight"],
         rationales.get(d["key"]))
        for d in CAREER_V1_DIMS
    ]
    await conn.executemany(
        """
        INSERT INTO public.score_dimensions
            (score_run_id, dimension, weight, raw_score, weighted_score, rationale)
        VALUES ($1::uuid, $2, $3, $4, $5, $6)
        """,
        rows,
    )


async def _upsert_match_score(conn, user_id: str, resume_id: str, job_id: str,
                               score: float, score_run_id: str) -> None:
    await conn.execute(
        """
        INSERT INTO public.match_scores
            (user_id, resume_id, job_id, score, score_run_id, computed_at)
        VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, now())
        ON CONFLICT (user_id, resume_id, job_id)
        DO UPDATE SET score = EXCLUDED.score,
                      score_run_id = EXCLUDED.score_run_id,
                      computed_at = now()
        """,
        user_id, resume_id, job_id, score, score_run_id,
    )


async def _record_observation(conn, run_id: str, kind: str, thought: str,
                               payload: dict | None = None) -> None:
    """Insert an agent_observations row. Compat trigger fills user_id from agent_runs."""
    action = json.dumps(payload or {})
    await conn.execute(
        """
        INSERT INTO public.agent_observations
            (run_id, tick, node_id, thought, action, outcome,
             stage, kind, observed_at)
        VALUES
            ($1::uuid, 0, 'match_scoring', $2, $3::jsonb, '{}'::jsonb,
             'scoring', $4, now())
        """,
        run_id, thought[:200], action, kind,
    )


async def _insert_operator_alert(conn, run_id: str, user_id: str,
                                  scored: int, errors: int) -> None:
    await conn.execute(
        """
        INSERT INTO public.operator_alerts
            (user_id, product, alert_kind, severity, subject_table, subject_id, message, details)
        VALUES ($1::uuid, 'career', 'match_scoring.complete', 'info',
                'agent_runs', $2::uuid, $3, $4::jsonb)
        ON CONFLICT (user_id, alert_kind, subject_table, subject_id) DO UPDATE
            SET message = EXCLUDED.message,
                details  = EXCLUDED.details,
                resolved_at = NULL
        """,
        user_id, run_id,
        f"Match scoring complete: {scored} scored, {errors} errors",
        json.dumps({"scored": scored, "errors": errors, "run_id": run_id}),
    )


# ── Per-job scoring pipeline ─────────────────────────────────────────────────


async def _score_one(run_id: str, user_id: str, resume_text: str, job: dict) -> dict:
    """Call LLM → parse → return dim_scores and rationales. Never raises."""
    from rova_agent.llm import llm_chat

    prompt = _build_prompt(resume_text, job)
    try:
        reply = await llm_chat(
            run_id=run_id,
            user_id=user_id,
            role="rova-classify",
            messages=[
                {"role": "system", "content": "You output strict JSON for a 10-dimension career fit rubric."},
                {"role": "user", "content": prompt},
            ],
            max_tokens=1024,
            temperature=0.2,
        )
        parsed = _extract_json(reply)
        if parsed:
            dim_scores, rationales = _coerce_scores(parsed)
        else:
            dim_scores, rationales = _fallback_scores()
    except Exception as exc:
        logger.warning("match_scoring.llm_failed", job_id=job["id"], error=str(exc))
        dim_scores, rationales = _fallback_scores()

    return {"dim_scores": dim_scores, "rationales": rationales}


# ── Semaphore ────────────────────────────────────────────────────────────────

import asyncio as _asyncio


class _Sem:
    def __init__(self, n: int) -> None:
        self._sem = _asyncio.Semaphore(n)

    async def __aenter__(self):
        await self._sem.acquire()

    async def __aexit__(self, *_):
        self._sem.release()


# ── Batch processor ─────────────────────────────────────────────────────────


async def _score_batch(
    *,
    run_id: str,
    user_id: str,
    resume_id: str,
    resume_text: str,
    jobs: list[dict],
    batch_index: int,
    total_batches: int,
) -> dict:
    """Score one batch of jobs; upsert results; record observation. Returns counters."""
    from rova_agent.db import get_pool

    scored = 0
    errors = 0
    sem = _Sem(LLM_CONCURRENCY)

    async def _process_job(job: dict) -> None:
        nonlocal scored, errors
        async with sem:
            result = await _score_one(run_id=run_id, user_id=user_id,
                                       resume_text=resume_text, job=job)
        dim_scores = result["dim_scores"]
        rationales = result["rationales"]
        overall = _compute_overall(dim_scores)
        grade = _grade(overall)
        score100 = round(min(100.0, max(0.0, overall * 20)) * 100) / 100

        pool = await get_pool()
        try:
            async with pool.acquire() as conn:
                score_run_id = await _upsert_score_run(
                    conn, user_id, job["id"], "career_v1", overall, grade,
                )
                await _insert_dimensions(conn, score_run_id, dim_scores, rationales)
                await _upsert_match_score(conn, user_id, resume_id, job["id"], score100, score_run_id)
            scored += 1
        except Exception as exc:
            logger.warning("match_scoring.db_write_failed", job_id=job["id"], error=str(exc))
            errors += 1

    await _asyncio.gather(*[_process_job(j) for j in jobs])

    # Record progress observation.
    pool = await get_pool()
    async with pool.acquire() as conn:
        await _record_observation(
            conn, run_id,
            kind="match_scoring.batch_complete",
            thought=f"Batch {batch_index + 1}/{total_batches}: {scored} scored, {errors} errors",
            payload={
                "batch_index": batch_index,
                "total_batches": total_batches,
                "processed": scored,
                "errors": errors,
            },
        )

    logger.info(
        "match_scoring.batch_done",
        run_id=run_id, batch=batch_index, total=total_batches,
        scored=scored, errors=errors,
    )
    return {"scored": scored, "errors": errors}


# ── Inngest function registration ────────────────────────────────────────────


def register_match_scoring_functions(client: inngest.Inngest) -> list[Any]:
    @client.create_function(
        fn_id="career-match-scoring",
        trigger=inngest.TriggerEvent(event="rova/career.match_scoring"),
        retries=2,
    )
    async def match_scoring_handler(ctx: inngest.Context, step: inngest.Step) -> dict:
        data = ctx.event.data or {}
        user_id: str = data.get("user_id", "")
        resume_id: str = data.get("resume_id", "")
        job_ids: list[str] | None = data.get("job_ids")
        run_id: str = data.get("run_id", str(uuid.uuid4()))

        if not user_id or not resume_id:
            raise ValueError("rova/career.match_scoring missing user_id or resume_id")

        logger.info("match_scoring.starting", run_id=run_id, user_id=user_id, resume_id=resume_id)

        # ── Fetch resume text ────────────────────────────────────────────────
        async def _load_resume() -> dict:
            from rova_agent.db import get_pool
            pool = await get_pool()
            async with pool.acquire() as conn:
                resume = await _fetch_resume(conn, resume_id)
            if not resume:
                raise ValueError(f"resume {resume_id} not found")
            return resume

        resume = await step.run("load-resume", _load_resume)
        resume_text: str = resume.get("raw_text") or ""

        # ── Resolve jobs to score ────────────────────────────────────────────
        async def _resolve_jobs() -> list[dict]:
            from rova_agent.db import get_pool
            pool = await get_pool()
            async with pool.acquire() as conn:
                if job_ids:
                    return await _fetch_jobs_by_ids(conn, job_ids)
                count = min(await _count_unscored(conn, resume_id), MAX_JOBS_TOTAL)
                if count == 0:
                    return []
                # Return the first page only to determine total_batches; full
                # fetch is done inside each batch step.
                return [{"__total__": count}]

        job_meta = await step.run("resolve-jobs", _resolve_jobs)

        # Determine total batch count.
        if job_ids:
            all_jobs = job_meta  # list of job dicts
            total_jobs = len(all_jobs)
            total_batches = math.ceil(total_jobs / BATCH_SIZE) or 1
        else:
            meta_total = job_meta[0].get("__total__", 0) if job_meta else 0
            total_jobs = meta_total
            total_batches = math.ceil(total_jobs / BATCH_SIZE) or 1

        if total_jobs == 0:
            # Mark run done and emit completion event.
            await _finalize(run_id=run_id, user_id=user_id, scored=0, errors=0, step=step, client=client)
            return {"run_id": run_id, "scored": 0, "errors": 0, "batches": 0}

        # ── Score each batch as a checkpointed step ──────────────────────────
        grand_scored = 0
        grand_errors = 0

        for batch_idx in range(total_batches):
            offset = batch_idx * BATCH_SIZE
            b_idx = batch_idx  # capture for closure

            async def _run_batch(
                _idx: int = b_idx,
                _offset: int = offset,
                _total: int = total_batches,
            ) -> dict:
                from rova_agent.db import get_pool
                pool = await get_pool()
                async with pool.acquire() as conn:
                    if job_ids:
                        batch_jobs = all_jobs[_offset: _offset + BATCH_SIZE]
                    else:
                        batch_jobs = await _fetch_unscored_jobs(conn, resume_id, BATCH_SIZE, _offset)

                if not batch_jobs:
                    return {"scored": 0, "errors": 0}

                return await _score_batch(
                    run_id=run_id,
                    user_id=user_id,
                    resume_id=resume_id,
                    resume_text=resume_text,
                    jobs=batch_jobs,
                    batch_index=_idx,
                    total_batches=_total,
                )

            result = await step.run(f"score-batch-{batch_idx}", _run_batch)
            grand_scored += result.get("scored", 0)
            grand_errors += result.get("errors", 0)

        # ── Finalize ─────────────────────────────────────────────────────────
        await _finalize(
            run_id=run_id, user_id=user_id,
            scored=grand_scored, errors=grand_errors,
            step=step, client=client,
        )

        logger.info("match_scoring.complete", run_id=run_id, scored=grand_scored, errors=grand_errors)
        return {"run_id": run_id, "scored": grand_scored, "errors": grand_errors, "batches": total_batches}

    return [match_scoring_handler]


async def _finalize(
    *, run_id: str, user_id: str, scored: int, errors: int,
    step: inngest.Step, client: inngest.Inngest,
) -> None:
    """Mark agent_runs done, insert operator_alert, emit completion event."""

    async def _write_completion() -> dict:
        from rova_agent.db import get_pool
        pool = await get_pool()
        async with pool.acquire() as conn:
            # Update agent_runs to done.
            await conn.execute(
                """
                UPDATE public.agent_runs
                   SET status = 'done', finished_at = now(), updated_at = now(),
                       current_thought = $2
                 WHERE id = $1::uuid
                """,
                run_id,
                f"Match scoring complete: {scored} scored, {errors} errors",
            )
            await _insert_operator_alert(conn, run_id, user_id, scored, errors)
        return {"ok": True}

    await step.run("finalize", _write_completion)

    # Emit completion event.
    async def _emit_complete() -> dict:
        await client.send(inngest.Event(
            name="rova/career.match_scoring.complete",
            data={
                "run_id": run_id,
                "user_id": user_id,
                "scored": scored,
                "errors": errors,
            },
        ))
        return {"sent": True}

    await step.run("emit-complete-event", _emit_complete)


__all__ = ["register_match_scoring_functions"]
