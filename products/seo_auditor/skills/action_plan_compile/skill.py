"""
products/seo-auditor — action-plan-compile skill.

Phase 0 Slice 0c: aggregate every finding row for an audit into one
rova-plan-routed LLM call that returns a prioritised 4-week action plan +
executive summary. Persist actions to <ext_schema>.action_plans and the
summary to <ext_schema>.action_plan_summaries.

Phase 1 Slice 1b: migrated off rova_agent.{db,llm} direct imports. DB and
LLM access flow through system.{db,llm}; the schema is interpolated from
PRODUCT.ext_schema via the `{schema}` placeholder.
"""

from __future__ import annotations

import json
import uuid
from typing import Any, Literal

import structlog
from pydantic import BaseModel, Field, ValidationError

from products.seo_auditor.product import PRODUCT
from system.db import acquire, query
from system.llm import llm_chat

logger = structlog.get_logger(__name__)


# ── Pydantic schema for the LLM response ─────────────────────────────────────

ActionTimeframe = Literal["week-1", "week-2", "week-3", "week-4"]
ActionEffort = Literal["small", "medium", "large"]


class Action(BaseModel):
    priority: int = Field(ge=1)
    timeframe: ActionTimeframe
    action: str = Field(min_length=1)
    expected_impact: str = Field(min_length=1)
    effort_estimate: ActionEffort
    related_finding_ids: list[str] = Field(default_factory=list)


class ActionPlan(BaseModel):
    actions: list[Action] = Field(min_length=1)
    summary: str = Field(min_length=1)


class ActionPlanParseError(RuntimeError):
    """Raised when the LLM repeatedly returns un-parseable structured output."""


_NIL_UUID = "00000000-0000-0000-0000-000000000000"


# ── Prompt construction ──────────────────────────────────────────────────────

_SYSTEM_PROMPT = (
    "You are a senior SEO consultant. Given a list of findings from a website "
    "audit, synthesise a prioritised 4-week action plan. Output JSON only. "
    "Produce 5 to 10 actions across timeframes week-1, week-2, week-3, week-4. "
    "Higher-impact, lower-effort items go in week-1 with the lowest priority "
    "numbers (1 = highest priority). For each action, list the finding_id "
    "values it addresses in related_finding_ids — only use ids you saw in the "
    "input. Do not invent ids. Conclude with a 2-3 sentence executive summary "
    "calling out the dominant themes and the expected lift if the plan is "
    "executed."
)


def _format_findings(findings: list[dict[str, Any]]) -> str:
    lines = []
    for f in findings:
        lines.append(
            f"- finding_id={f['id']} | severity={f['severity']} | "
            f"category={f['category']} | finding={f['finding']} | "
            f"recommendation={f['recommendation']}"
        )
    return "\n".join(lines)


def _user_prompt(audit_id: str, findings: list[dict[str, Any]]) -> str:
    return (
        f"Audit id: {audit_id}\n"
        f"Total findings: {len(findings)}\n\n"
        "Findings list (one per line, finding_id is the uuid you must reference "
        "in related_finding_ids):\n"
        f"{_format_findings(findings)}\n\n"
        "Return JSON of shape:\n"
        "{\"actions\": ["
        "{\"priority\": <int 1=highest>, "
        "\"timeframe\": \"week-1|week-2|week-3|week-4\", "
        "\"action\": \"<one sentence>\", "
        "\"expected_impact\": \"<one sentence>\", "
        "\"effort_estimate\": \"small|medium|large\", "
        "\"related_finding_ids\": [\"<uuid>\", ...]}"
        ", ...], \"summary\": \"<2-3 sentences>\"}\n"
        "JSON only."
    )


async def _compile_plan(
    *,
    audit_id: str,
    findings: list[dict[str, Any]],
    run_id: str,
    model_role: str,
) -> ActionPlan:
    """One call + up to two retries on parse failure."""
    messages = [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {"role": "user", "content": _user_prompt(audit_id, findings)},
    ]

    last_err: Exception | None = None
    raw = ""
    for attempt in (1, 2, 3):
        raw = await llm_chat(
            PRODUCT,
            run_id=run_id,
            user_id=_NIL_UUID,
            role=model_role,
            messages=messages,
            max_tokens=2048,
            temperature=0.4,
            response_format={"type": "json_object"},
        )
        try:
            data = json.loads(raw)
            plan = ActionPlan.model_validate(data)
        except (json.JSONDecodeError, ValidationError) as exc:
            last_err = exc
            logger.warning(
                "action_plan_compile.parse_failed",
                audit_id=audit_id,
                attempt=attempt,
                err=str(exc)[:300],
                raw_head=raw[:200],
            )
            continue
        return plan

    raise ActionPlanParseError(
        f"Failed to parse action plan JSON for audit {audit_id!r} after 3 attempts: {last_err}"
    )


def _filter_known_finding_ids(
    proposed: list[str],
    known: set[str],
) -> list[str]:
    """Drop ids the LLM hallucinated; keep order; de-dup."""
    out: list[str] = []
    seen: set[str] = set()
    for raw in proposed:
        s = str(raw).strip()
        if s in known and s not in seen:
            out.append(s)
            seen.add(s)
    return out


# ── Skill entrypoint ─────────────────────────────────────────────────────────

async def run(inputs: dict[str, Any]) -> dict[str, Any]:
    """
    Args:
      inputs.audit_id:    <ext_schema>.audits.id (required)
      inputs.model_role:  LiteLLM role group (default 'rova-plan')

    Returns:
      {"audit_id": str, "actions_count": int, "summary": str}
    """
    audit_id = inputs["audit_id"]
    model_role = inputs.get("model_role", "rova-plan")
    run_id = str(uuid.uuid4())

    rows = await query(
        PRODUCT,
        """
        SELECT id, category, severity, finding, recommendation
          FROM {schema}.findings
         WHERE audit_id = $1::uuid
         ORDER BY severity, category, created_at
        """,
        audit_id,
    )

    findings = [
        {
            "id": str(r["id"]),
            "category": r["category"],
            "severity": r["severity"],
            "finding": r["finding"],
            "recommendation": r["recommendation"],
        }
        for r in rows
    ]
    if not findings:
        logger.warning("action_plan_compile.no_findings", audit_id=audit_id)
        return {"audit_id": audit_id, "actions_count": 0, "summary": ""}

    logger.info(
        "action_plan_compile.starting",
        audit_id=audit_id,
        run_id=run_id,
        model_role=model_role,
        findings_count=len(findings),
    )

    plan = await _compile_plan(
        audit_id=audit_id,
        findings=findings,
        run_id=run_id,
        model_role=model_role,
    )

    known_ids = {f["id"] for f in findings}

    async with acquire(PRODUCT) as conn:
        async with conn.transaction():
            # Replace prior plan + summary so reruns are idempotent.
            await conn.execute(
                f"DELETE FROM {PRODUCT.ext_schema}.action_plans WHERE audit_id = $1::uuid",
                audit_id,
            )
            await conn.execute(
                f"DELETE FROM {PRODUCT.ext_schema}.action_plan_summaries WHERE audit_id = $1::uuid",
                audit_id,
            )
            for action in plan.actions:
                related = _filter_known_finding_ids(
                    action.related_finding_ids, known_ids
                )
                # Cast list[str] -> uuid[] via asyncpg by passing UUID objects.
                related_uuids = [uuid.UUID(s) for s in related]
                await conn.execute(
                    f"""
                    INSERT INTO {PRODUCT.ext_schema}.action_plans
                      (audit_id, priority, timeframe, action,
                       expected_impact, effort_estimate, related_finding_ids)
                    VALUES ($1::uuid, $2, $3, $4, $5, $6, $7)
                    """,
                    audit_id,
                    action.priority,
                    action.timeframe,
                    action.action,
                    action.expected_impact,
                    action.effort_estimate,
                    related_uuids,
                )
            await conn.execute(
                f"""
                INSERT INTO {PRODUCT.ext_schema}.action_plan_summaries (audit_id, summary)
                VALUES ($1::uuid, $2)
                """,
                audit_id,
                plan.summary,
            )

    logger.info(
        "action_plan_compile.complete",
        audit_id=audit_id,
        run_id=run_id,
        actions_count=len(plan.actions),
    )
    return {
        "audit_id": audit_id,
        "actions_count": len(plan.actions),
        "summary": plan.summary,
    }
