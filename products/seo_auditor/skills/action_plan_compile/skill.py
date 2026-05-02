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
from system.judge import JudgeRubric, judge
from system.llm import llm_chat
from system.memory import MemoryKind, record_learning, record_observation
from system.run import close_run, open_run
from system.ui import UISurface

logger = structlog.get_logger(__name__)


_ACTION_PLAN_DOWNLOAD_ID = "a-action-download"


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
      inputs.audit_id:      <ext_schema>.audits.id (required)
      inputs.model_role:    LiteLLM role group (default 'rova-plan')
      inputs.agent_run_id:  optional public.agent_runs.id; if not supplied
                            we open one + close at the end (Slice 1c
                            backport — proves the engine memory + judge
                            facades work for SEO Auditor too).
      inputs.user_id:       REQUIRED — public.profiles.id of the caller.
                            Slice 2b removed the dev-user fallback; runs
                            without a user_id are rejected.

    Returns:
      {"audit_id": str, "actions_count": int, "summary": str,
       "observation_id": str | None, "learning_id": str | None,
       "judge_score": int | None}
    """
    audit_id = inputs["audit_id"]
    model_role = inputs.get("model_role", "rova-plan")
    run_id = str(uuid.uuid4())
    user_id = inputs.get("user_id")
    if not user_id:
        raise ValueError(
            "action-plan-compile requires inputs.user_id (multi-tenant; "
            "no dev-user fallback after Slice 2b)."
        )
    agent_run_id = inputs.get("agent_run_id")
    # Slice 2f: optional surface emission. Empty without (goal_id,
    # thread_id) — keeps the legacy CLI path identical.
    goal_id: str | None = inputs.get("goal_id")
    thread_id: str | None = inputs.get("thread_id")
    opened_agent_run = False
    if not agent_run_id:
        try:
            agent_run_id = await open_run(
                product=PRODUCT,
                user_id=user_id,
                goal=f"SEO audit finalize for {audit_id}",
            )
            opened_agent_run = True
        except Exception as exc:  # noqa: BLE001
            logger.warning("action_plan.open_agent_run_failed", error=str(exc))
            agent_run_id = None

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

    # ── Engine backport: ONE observation + ONE learning + ONE judge sample.
    observation_id: str | None = None
    learning_id: str | None = None
    judge_score: int | None = None
    if agent_run_id:
        observation_id = await record_observation(
            product=PRODUCT,
            run_id=agent_run_id,
            user_id=user_id,
            node_id="action_plan_compile.finalize",
            thought=f"Audit {audit_id[:8]} compiled into {len(plan.actions)} actions",
            action={"audit_id": audit_id, "actions_count": len(plan.actions)},
            outcome={"summary_head": plan.summary[:120]},
            tick=len(plan.actions),
        )
        try:
            fragment_uuid = await record_learning(
                product=PRODUCT,
                user_id=user_id,
                content=plan.summary,
                kind=MemoryKind.lesson,
                source_run_id=agent_run_id,
                extra_meta={"audit_id": audit_id, "actions_count": len(plan.actions)},
            )
            learning_id = str(fragment_uuid)
        except Exception as exc:  # noqa: BLE001
            logger.warning("action_plan.record_learning_failed", error=str(exc))

    # Judge sample: pick the highest-priority action's first related finding.
    if findings:
        sample = findings[0]
        candidate = (
            f"Finding: {sample['finding']}\n"
            f"Severity: {sample['severity']}\n"
            f"Recommendation: {sample['recommendation']}"
        )
        try:
            jr = await judge(
                product=PRODUCT,
                rubric=JudgeRubric(
                    criteria=[
                        "Finding is concrete and refers to a specific page-level issue",
                        "Severity matches the actual impact on SEO",
                        "Recommendation is specific to this page, not generic SEO advice",
                    ],
                    max_score=10,
                ),
                candidate=candidate,
                run_id=run_id,
                user_id=user_id,
            )
            if jr.score >= 0:
                judge_score = jr.score
                logger.info(
                    "action_plan.judge_sample",
                    audit_id=audit_id,
                    score=jr.score,
                )
        except Exception as exc:  # noqa: BLE001
            logger.warning("action_plan.judge_failed", error=str(exc))

    # Slice 2f: final dashboard emission. set_data populates the
    # action plan items; a paired Action button + chat ack lands the
    # user in "audit complete, here's your download" state. Bundled
    # so the spec change and the chat ack are atomic in one tx.
    if goal_id and user_id:
        try:
            await _emit_action_plan_complete(
                user_id=user_id,
                goal_id=goal_id,
                thread_id=thread_id,
                run_id=agent_run_id,
                audit_id=audit_id,
                actions=plan.actions,
                summary=plan.summary,
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "action_plan_compile.emit_failed",
                error=str(exc),
                audit_id=audit_id,
            )

    if opened_agent_run and agent_run_id:
        await close_run(agent_run_id, status="done")

    logger.info(
        "action_plan_compile.complete",
        audit_id=audit_id,
        run_id=run_id,
        actions_count=len(plan.actions),
        observation_id=observation_id,
        learning_id=learning_id,
        judge_score=judge_score,
    )
    return {
        "audit_id": audit_id,
        "actions_count": len(plan.actions),
        "summary": plan.summary,
        "observation_id": observation_id,
        "learning_id": learning_id,
        "judge_score": judge_score,
    }


# ── UI Surface helpers (Slice 2f) ─────────────────────────────────────────────


async def _emit_action_plan_complete(
    *,
    user_id: str,
    goal_id: str,
    thread_id: str | None,
    run_id: str | None,
    audit_id: str,
    actions: list[Action],
    summary: str,
) -> None:
    """Final dashboard update + chat ack.

    Idempotent on re-dispatch: the Action button is keyed by a stable
    id (_ACTION_PLAN_DOWNLOAD_ID), and re-emitting just refreshes
    `data.action_plan` instead of double-adding the button.
    """
    surface = await UISurface.get_or_create(
        user_id=user_id,
        goal_id=goal_id,
        product=PRODUCT.slug,
        starter=None,
    )
    spec = surface.current_spec
    components = spec.get("components", {})
    high_count = (
        spec.get("data", {}).get("high_severity_delta")
        or spec.get("data", {}).get("high_severity_count")
        or 0
    )
    findings_count = spec.get("data", {}).get("findings_count", 0)

    plan_items = [
        {
            "priority": a.priority,
            "timeframe": a.timeframe,
            "action": a.action,
            "expected_impact": a.expected_impact,
            "effort_estimate": a.effort_estimate,
        }
        for a in actions
    ]
    next_data = {
        **spec.get("data", {}),
        "action_plan": plan_items,
        "summary": summary,
        "audit_complete": True,
        "audit_id": audit_id,
    }

    chat_kwargs: dict[str, Any] | None = None
    if thread_id:
        chat_kwargs = {
            "thread_id": thread_id,
            "content": (
                f"Audit complete — {findings_count} findings, "
                f"{high_count} high-severity. Action plan ready for "
                f"download."
            ),
            "run_id": run_id,
        }

    if _ACTION_PLAN_DOWNLOAD_ID in components:
        # Re-dispatch: spec already carries the Action button. Just
        # set_data + atomic chat ack.
        await surface.set_data(
            run_id=run_id,
            data=next_data,
            chat_message_kwargs=chat_kwargs,
        )
        return

    # First emission: add the Action component + append to root +
    # set_data via a single ui_patch (the data refresh rides as the
    # last op so the catalog validator sees one consistent spec).
    ops = [
        {
            "op": "add",
            "path": f"/components/{_ACTION_PLAN_DOWNLOAD_ID}",
            "value": {
                "type": "Action",
                "props": {
                    "label": "Download action plan PDF",
                    "kind": "primary",
                    "onClick": {
                        "kind": "tool",
                        "name": "download_action_plan_pdf",
                        "args": {"audit_id": audit_id},
                    },
                },
            },
        },
        {
            "op": "add",
            "path": "/components/a-root/props/children/-",
            "value": _ACTION_PLAN_DOWNLOAD_ID,
        },
        {
            "op": "replace",
            "path": "/data",
            "value": next_data,
        },
    ]
    await surface.patch(
        run_id=run_id,
        ops=ops,
        chat_message_kwargs=chat_kwargs,
    )
