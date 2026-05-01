"""
system/judge.py — LLM-judge benchmarking, single function shape.

Phase 1 Slice 1c: every product needs to occasionally check its own
output quality. Hand-rolling judge prompts in every skill diverges fast.
This module provides ONE function — `judge(...)` — that takes a rubric
+ candidate + optional references and returns a JudgeResult.

Slice 1c is intentionally a benchmark *function*, not a benchmark
*suite*. Tracking, regression dashboards, multi-rubric harness all live
in later slices.

Usage:

    from system.judge import judge, JudgeRubric

    rubric = JudgeRubric(
        criteria=["Findings are concrete and actionable",
                  "Severity levels match the actual issue impact",
                  "Recommendations are specific to the page, not generic SEO"],
        max_score=10,
    )
    result = await judge(
        product=PRODUCT,
        rubric=rubric,
        candidate="<JSON output of the skill>",
        references=None,           # optional gold-standard for diff scoring
        run_id=run_id,
        user_id=user_id,
    )
    # result.score: int 0..10; result.rationale: short markdown.

The judge call goes through the engine's LLM gateway with role='rova-plan'
(the slow/expensive model — judges deserve it). The LLM responds with
JSON; we parse with Pydantic. Failure modes are non-load-bearing: if the
judge fails to parse, we return a JudgeResult with score=-1 and the raw
text in rationale, so the caller can surface "judge unavailable" without
crashing the run.

Plant a TODO for the harness shape in later slices.
"""

from __future__ import annotations

import json
import uuid
from dataclasses import dataclass

import structlog
from pydantic import BaseModel, Field, ValidationError

from system.llm import llm_chat
from system.product import Product

__all__ = ["judge", "JudgeRubric", "JudgeResult"]

logger = structlog.get_logger(__name__)


@dataclass(frozen=True, slots=True)
class JudgeRubric:
    criteria: list[str]
    max_score: int = 10


@dataclass(frozen=True, slots=True)
class JudgeResult:
    score: int           # 0..max_score; -1 means "judge failed to parse"
    rationale: str       # markdown
    raw_response: str    # the LLM's literal output, for audit


class _JudgePydanticModel(BaseModel):
    score: int = Field(ge=0)
    rationale: str = Field(min_length=1)


_SYSTEM_PROMPT = (
    "You are a strict, honest judge of agent output quality. You will be "
    "given a rubric (criteria + max_score), the candidate output to judge, "
    "and optionally a reference example. Score the candidate from 0 to "
    "max_score. Your rationale must reference the criteria explicitly. "
    "Output JSON only with shape: {\"score\": <int>, \"rationale\": <str>}. "
    "Be terse. No preamble."
)


def _user_prompt(
    rubric: JudgeRubric,
    candidate: str,
    references: list[str] | None,
) -> str:
    bullets = "\n".join(f"  - {c}" for c in rubric.criteria)
    refs_section = ""
    if references:
        refs_text = "\n\n---\n\n".join(references[:3])
        refs_section = f"\n\n=== REFERENCES (gold standard) ===\n{refs_text}\n"
    candidate_clipped = candidate[:8000]
    return (
        f"=== RUBRIC (max_score={rubric.max_score}) ===\n{bullets}\n"
        f"{refs_section}"
        f"\n=== CANDIDATE ===\n{candidate_clipped}\n"
        "\nReturn JSON only."
    )


async def judge(
    *,
    product: Product,
    rubric: JudgeRubric,
    candidate: str,
    references: list[str] | None = None,
    run_id: str | None = None,
    user_id: str = "00000000-0000-0000-0000-000000000000",
    model_role: str = "rova-plan",
) -> JudgeResult:
    """
    Score a candidate output against a rubric. Returns JudgeResult with
    score in [0, rubric.max_score] (or -1 on parse failure, with raw text
    in rationale).
    """
    rid = run_id or str(uuid.uuid4())
    messages = [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {"role": "user", "content": _user_prompt(rubric, candidate, references)},
    ]
    raw = ""
    try:
        raw = await llm_chat(
            product,
            run_id=rid,
            user_id=user_id,
            role=model_role,
            messages=messages,
            max_tokens=1024,
            temperature=0.1,
            response_format={"type": "json_object"},
        )
        data = json.loads(raw)
        parsed = _JudgePydanticModel.model_validate(data)
        score = min(parsed.score, rubric.max_score)
        logger.info(
            "system.judge.scored",
            product=product.slug,
            score=score,
            max_score=rubric.max_score,
        )
        return JudgeResult(score=score, rationale=parsed.rationale, raw_response=raw)
    except (json.JSONDecodeError, ValidationError) as exc:
        logger.warning(
            "system.judge.parse_failed",
            product=product.slug,
            err=str(exc)[:300],
            raw_head=raw[:200],
        )
        return JudgeResult(
            score=-1,
            rationale=f"Judge parse failed: {exc}",
            raw_response=raw,
        )

# TODO(phase-1-slice-1d-or-later): benchmark harness shape — multi-rubric,
# regression suite, persistence to a benchmarks table, dashboard.
