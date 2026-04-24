"""
Learning hook — reflect on a completed goal iteration and write memory fragments.

Called at the end of each Inngest goal step with the run's agent_observations rows.

Extracts:
  - Winning content templates (kind=lesson)
  - Corrections the user made before approving (kind=correction)
  - Outcome deltas vs predictions (kind=outcome)

Each fragment is attributable to the source_run_id.

OSS inspiration:
  - langchain-ai/social-media-agent src/utils/memory.ts (reflection prompt structure)
  - agno-agi/agno cookbook/11_memory (user memory patterns)
"""

from __future__ import annotations

import json
from typing import Any
from uuid import UUID

import httpx
import structlog
from opentelemetry import trace as otel_trace

from rova_agent.memory.schema import MemoryKind, MemoryWrite
from rova_agent.memory import store

logger = structlog.get_logger(__name__)


async def reflect_and_learn(
    *,
    run_id: UUID,
    user_id: UUID,
    goal: str,
    observations: list[dict[str, Any]],
    pool: Any,
) -> int:
    """
    Reflect on a completed run's observations and write learning fragments.

    Args:
        run_id:       The completed agent run UUID.
        user_id:      Owner of the run (memory is scoped to this user).
        goal:         Goal identifier (e.g. "f07_linkedin_interview").
        observations: List of agent_observations rows for this run.
                      Each should have keys: step, thought, action, outcome,
                      predicted_outcome (optional), was_approved (optional).
        pool:         asyncpg Pool.

    Returns:
        Number of memory fragments written.
    """
    tracer = _tracer()
    with tracer.start_as_current_span("rova.memory.reflect_and_learn") as span:
        span.set_attribute("rova.user_id", str(user_id))
        span.set_attribute("rova.run_id", str(run_id))
        span.set_attribute("memory.goal", goal)
        span.set_attribute("memory.observation_count", len(observations))

        if not observations:
            logger.info("learn.no_observations", run_id=str(run_id))
            return 0

        # 1. Extract corrections (user edited/rejected before approval)
        correction_fragments = _extract_corrections(observations, run_id, user_id)

        # 2. LLM reflection for lessons + outcome deltas
        lessons, outcome_deltas = await _llm_reflect(
            run_id=run_id,
            goal=goal,
            observations=observations,
        )

        # 3. Write all fragments
        fragments_written = 0

        for content in lessons:
            write = MemoryWrite(
                user_id=user_id,
                kind=MemoryKind.lesson,
                content=content,
                meta={"goal": goal, "run_id": str(run_id)},
                source_run_id=run_id,
            )
            await store.write_long(write, pool=pool)
            fragments_written += 1

        for content in outcome_deltas:
            write = MemoryWrite(
                user_id=user_id,
                kind=MemoryKind.outcome,
                content=content,
                meta={"goal": goal, "run_id": str(run_id)},
                source_run_id=run_id,
            )
            await store.write_long(write, pool=pool)
            fragments_written += 1

        for corr_write in correction_fragments:
            await store.write_long(corr_write, pool=pool)
            fragments_written += 1

        logger.info(
            "learn.complete",
            run_id=str(run_id),
            user_id=str(user_id),
            lessons=len(lessons),
            outcomes=len(outcome_deltas),
            corrections=len(correction_fragments),
            total=fragments_written,
        )

        # Langfuse event
        _emit_langfuse_learn_event(run_id, user_id, goal, fragments_written)

        return fragments_written


def _extract_corrections(
    observations: list[dict[str, Any]],
    run_id: UUID,
    user_id: UUID,
) -> list[MemoryWrite]:
    """
    Extract correction fragments from observations where the user edited the output.

    An observation is a correction candidate when:
      - was_approved == True AND original_action != final_action  (user edited)
      - was_approved == False AND rejection_note is set           (user rejected with note)
    """
    corrections: list[MemoryWrite] = []

    for obs in observations:
        original = obs.get("action") or obs.get("original_action", "")
        final = obs.get("final_action") or obs.get("approved_action", "")
        was_approved = obs.get("was_approved")
        rejection_note = obs.get("rejection_note") or obs.get("note")

        if was_approved and final and original and final != original:
            # User edited before approving
            content = (
                f"User corrected agent output.\n"
                f"Original: {original}\n"
                f"Corrected: {final}"
            )
            corrections.append(
                MemoryWrite(
                    user_id=user_id,
                    kind=MemoryKind.correction,
                    content=content,
                    meta={
                        "original": original,
                        "corrected": final,
                        "correction_kind": "edit",
                        "observation_step": obs.get("step"),
                        "run_id": str(run_id),
                    },
                    source_run_id=run_id,
                )
            )
        elif was_approved is False and rejection_note:
            # User rejected with a note
            content = (
                f"User rejected agent output with note: {rejection_note}\n"
                f"Rejected output: {original}"
            )
            corrections.append(
                MemoryWrite(
                    user_id=user_id,
                    kind=MemoryKind.correction,
                    content=content,
                    meta={
                        "original": original,
                        "rejection_note": rejection_note,
                        "correction_kind": "reject_with_note",
                        "observation_step": obs.get("step"),
                        "run_id": str(run_id),
                    },
                    source_run_id=run_id,
                )
            )

    return corrections


async def _llm_reflect(
    *,
    run_id: UUID,
    goal: str,
    observations: list[dict[str, Any]],
) -> tuple[list[str], list[str]]:
    """
    LLM reflection: extract lessons and outcome deltas from observations.

    Returns (lessons, outcome_deltas) — each a list of plain text strings.
    Falls back to empty lists if the LLM call fails (non-fatal).
    """
    obs_text = json.dumps(observations, default=str, indent=2)[:8000]  # cap tokens

    prompt = f"""You are a learning system for an AI social media agent.

Goal: {goal}
Run ID: {run_id}

Agent observations from this run:
{obs_text}

Extract two things and return ONLY valid JSON in this exact format:
{{
  "lessons": [
    "Concise lesson 1 (e.g. template that worked, timing that succeeded, tone that resonated)",
    "Concise lesson 2"
  ],
  "outcome_deltas": [
    "Outcome delta 1 (e.g. predicted X engagements, actual was Y — calibration note)",
    "Outcome delta 2"
  ]
}}

Rules:
- lessons: 1-5 generalizable insights about what worked or didn't in this run.
- outcome_deltas: 0-3 cases where predicted outcome differed significantly from actual.
- Be terse (≤ 100 words per item). No essays.
- If there are no clear lessons or deltas, return empty lists.
"""

    try:
        from rova_agent.settings import get_settings
        settings = get_settings()
        api_key = settings.GEMINI_API_KEY

        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"gemini-2.0-flash:generateContent?key={api_key}"
        )
        payload = {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {
                "maxOutputTokens": 1024,
                "temperature": 0.3,
                "responseMimeType": "application/json",
            },
        }

        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(url, json=payload)
            resp.raise_for_status()

        data = resp.json()
        raw_text = data["candidates"][0]["content"]["parts"][0]["text"]

        # Parse JSON (responseMimeType=application/json should guarantee valid JSON)
        result = json.loads(raw_text)
        lessons = result.get("lessons", [])
        outcome_deltas = result.get("outcome_deltas", [])

        # Sanitise: ensure lists of strings
        lessons = [str(x) for x in lessons if x]
        outcome_deltas = [str(x) for x in outcome_deltas if x]

        return lessons, outcome_deltas

    except Exception as exc:
        logger.warning(
            "learn.llm_reflect.failed",
            run_id=str(run_id),
            error=str(exc),
        )
        return [], []


def _tracer() -> otel_trace.Tracer:
    try:
        from rova_agent.observability.otel import get_tracer
        return get_tracer()
    except RuntimeError:
        return otel_trace.get_tracer("rova-agent.memory")


def _emit_langfuse_learn_event(
    run_id: UUID,
    user_id: UUID,
    goal: str,
    fragments_written: int,
) -> None:
    try:
        from rova_agent.observability.langfuse_client import get_langfuse
        lf = get_langfuse()
        lf.event(
            name="memory.reflect_and_learn",
            metadata={
                "run_id": str(run_id),
                "user_id": str(user_id),
                "goal": goal,
                "fragments_written": fragments_written,
            },
        )
    except Exception:
        pass
