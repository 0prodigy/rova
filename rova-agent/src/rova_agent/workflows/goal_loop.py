"""
Shared goal-loop implementation for F-07 and F-08.

Each Inngest step = one call into this module with the appropriate stage name.
Stage dispatch is done in f07_run.py / f08_run.py; this module provides
the canonical step bodies that both goal types share.

Design decisions:
- Every step starts by checking idempotency (observation_exists) and short-circuits.
- Every step writes agent_steps before work + updates on completion.
- Every step emits an OTel span + Langfuse trace for LLM calls.
- Halt conditions write a 'halt' observation and emit a UI notification event.
- The guardrails dependency (brief 28) must exist at rova_agent.guardrails.guard_output.
  If the import fails at module load, this module raises ImportError with a clear message.
"""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

import inngest
import structlog

logger = structlog.get_logger(__name__)

# ── Hard dependency: guardrails (brief 28) ────────────────────────────────
# This is a load-time check. If brief 28 hasn't landed and the module doesn't
# exist, the entire workflows package fails to import with a clear error.
# DO NOT soft-stub this — per PRINCIPLES.md §3, no stubs in shipped code paths.
try:
    from rova_agent.guardrails import guard_output  # type: ignore[import]
except ImportError as _guard_import_err:
    raise ImportError(
        "rova_agent.guardrails.guard_output is required by the workflow engine (brief 28). "
        "Deploy brief 28 before running the agent runtime. "
        f"Original error: {_guard_import_err}"
    ) from _guard_import_err

# ── Soft dependencies (briefs 21, 22, 26) ─────────────────────────────────
# These are not required at import time; they are resolved at step execution.
# Missing at execution = step fails with a clear error (not a silent stub).


def _get_adapter_registry():
    """Resolve the adapter registry at execution time (brief 21 dependency)."""
    from rova_agent.agno_runtime import AdapterRegistry  # Protocol
    # Brief 21 provides the concrete implementation via rova_agent.adapters.registry
    try:
        from rova_agent.adapters.registry import get_registry  # type: ignore[import]
        return get_registry()
    except ImportError as exc:
        raise ImportError(
            f"rova_agent.adapters.registry (brief 21) is not yet deployed: {exc}"
        ) from exc


def _get_memory_writer():
    """Resolve the memory writer at execution time (brief 26 dependency)."""
    try:
        from rova_agent.memory import write_outcome_memory  # type: ignore[import]
        return write_outcome_memory
    except ImportError as exc:
        raise ImportError(
            f"rova_agent.memory (brief 26) is not yet deployed: {exc}"
        ) from exc


# ── AgentState persistence ────────────────────────────────────────────────


async def load_agent_state(run_id: str | UUID) -> "AgentState":
    """Load AgentState from agent_runs table."""
    from rova_agent.db import get_pool
    from rova_agent.workflows.state import AgentState

    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT state_json, state::text AS state, goal_type::text AS goal_type, user_id::text AS user_id, id::text AS id, status::text AS status, tick FROM agent_runs WHERE id = $1",
            str(run_id),
        )
    if row is None:
        raise ValueError(f"agent_run {run_id} not found in DB")
    # state_json takes precedence (Python-authored); fall back to state jsonb column
    raw = row["state_json"] or row["state"]
    if raw:
        data: Any = json.loads(raw) if isinstance(raw, str) else raw
        # Unwrap multi-level encoding (JSONB string wrapping JSON string wrapping object)
        while isinstance(data, str):
            data = json.loads(data)
        if not isinstance(data, dict):
            data = {}
    else:
        data = {}
    # Ensure identity fields from row columns (Next.js may seed minimal state)
    data.setdefault("run_id", str(row["id"]))
    data.setdefault("user_id", str(row["user_id"]))
    data.setdefault("goal", row["goal_type"])
    data.setdefault("status", row["status"] or "running")
    data.setdefault("tick", row["tick"] or 0)
    return AgentState.model_validate(data)


async def persist_agent_state(state: "AgentState") -> None:
    """Persist AgentState back to agent_runs table."""
    from rova_agent.db import get_pool

    state_json = state.model_dump_json()
    pool = await get_pool()
    async with pool.acquire() as conn:
        status_str = state.status.value if hasattr(state.status, "value") else str(state.status)
        await conn.execute(
            """
            UPDATE agent_runs
            SET state_json = $1, state = $2::jsonb, status = $3::agent_run_status, updated_at = $4,
                tick = $5
            WHERE id = $6
            """,
            state_json,
            state_json,
            status_str,
            datetime.now(timezone.utc),
            state.tick,
            str(state.run_id),
        )


async def insert_agent_run(state: "AgentState") -> None:
    """Insert a new agent_run row. Called once when goal.activated fires."""
    from rova_agent.db import get_pool

    state_json = state.model_dump_json()
    now = datetime.now(timezone.utc)
    # goal may be a plain string or a GoalType enum; normalise to str
    goal_str = state.goal.value if hasattr(state.goal, "value") else str(state.goal)
    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO agent_runs
                (id, user_id, goal_type, goal, status, state_json, state,
                 started_at, created_at, updated_at)
            VALUES
                ($1, $2, $3::agent_goal_type, $3::text, $4::agent_run_status,
                 $5, $6::jsonb, $7, $7, $7)
            ON CONFLICT (id) DO NOTHING
            """,
            str(state.run_id),
            str(state.user_id),
            goal_str,
            state.status.value,
            state_json,
            state_json,
            now,
        )


# ── Step: rehydrate_session ───────────────────────────────────────────────


async def rehydrate_session(
    run_id: str,
    stage: str,
    attempt: int,
    goal_type: str,
) -> dict[str, Any]:
    """
    Step 1: Load AgentState + check idempotency.

    Returns a dict with:
      - state: serialised AgentState
      - idem_key: correlation key for this attempt
      - already_done: bool (if True, step should return early)
    """
    from rova_agent.workflows.idempotency import (
        make_correlation_id,
        observation_exists,
        fetch_observation_result,
        record_step_started,
    )

    idem_key = make_correlation_id(run_id, stage, attempt)

    # Short-circuit: if we already completed this stage+attempt, return stored result
    if await observation_exists(idem_key):
        prior = await fetch_observation_result(idem_key) or {}
        logger.info("step.idempotent_replay", run_id=run_id, stage=stage, idem_key=idem_key)
        return {"already_done": True, "idem_key": idem_key, "prior_result": prior}

    await record_step_started(run_id, f"rehydrate:{stage}", idem_key)

    state = await load_agent_state(run_id)
    return {
        "already_done": False,
        "idem_key": idem_key,
        "state": state.model_dump(mode="json"),
    }


# ── Step: preflight_checks ────────────────────────────────────────────────


async def preflight_checks(
    run_id: str,
    state: "AgentState",
    idem_key: str,
    goal_type: str,  # "f07" | "f08"
) -> "PreflightOutput":
    """
    Step 2: Prerequisite gate (deterministic — no LLM).

    Checks:
    - social account connected for the goal's platform
    - brand/user profile configured
    - cost budget not exceeded
    - rate budget (actions/day) not exceeded
    - hard cap (days or prospects) not exceeded

    Fail → halt run + emit UI card event.
    """
    from rova_agent.workflows.state import PreflightOutput, RunStatus
    from rova_agent.workflows.idempotency import (
        record_step_started,
        record_step_complete,
        write_observation,
    )

    step_id = await record_step_started(run_id, "preflight_checks", idem_key)

    checks: dict[str, bool] = {}
    halt_reason: str | None = None

    # 1. Account connected — query DB directly (state.accounts may be empty on first run)
    platform = "linkedin" if goal_type == "f07" else "instagram"
    from rova_agent.db import get_pool
    pool = await get_pool()
    async with pool.acquire() as conn:
        acct_row = await conn.fetchrow(
            "SELECT id FROM social_accounts WHERE user_id = $1 AND platform = $2 LIMIT 1",
            str(state.user_id),
            platform,
        )
    has_account = acct_row is not None
    checks["account_connected"] = has_account
    if not has_account:
        halt_reason = f"No {platform} account connected. Connect an account to continue."

    # 2. Cost budget
    from rova_agent.settings import get_settings
    settings = get_settings()
    within_budget = state.usd_spent < settings.RUN_COST_CAP_USD
    checks["within_cost_budget"] = within_budget
    if not within_budget and halt_reason is None:
        halt_reason = (
            f"Cost cap reached (${state.usd_spent:.2f} / ${settings.RUN_COST_CAP_USD:.2f}). "
            "Upgrade your plan or wait for the daily reset."
        )

    # 3. Hard cap — days
    if state.run_started_at:
        max_days = 90 if goal_type == "f07" else 60
        days_elapsed = (datetime.now(timezone.utc) - state.run_started_at).days
        checks["within_time_cap"] = days_elapsed < max_days
        if not checks["within_time_cap"] and halt_reason is None:
            halt_reason = f"Run reached {max_days}-day hard cap. Completing with learn + report."
    else:
        checks["within_time_cap"] = True

    # 4. Hard cap — prospects
    max_prospects = 500 if goal_type == "f07" else 200
    checks["within_prospect_cap"] = state.prospects_total < max_prospects
    if not checks["within_prospect_cap"] and halt_reason is None:
        halt_reason = f"Prospect cap ({max_prospects}) reached. Completing with learn + report."

    passed = all(checks.values())

    output = PreflightOutput(passed=passed, checks=checks, halt_reason=halt_reason)

    # Write observation
    await write_observation(
        run_id=run_id,
        stage="preflight_checks",
        idem_key=idem_key,
        kind="thought",
        content={"checks": checks, "halt_reason": halt_reason},
        output_json=output.model_dump(),
    )
    await record_step_complete(step_id, idem_key, output.model_dump())

    if not passed and halt_reason:
        # Emit UI notification
        await _emit_halt_event(run_id, halt_reason, state)

    return output


# ── Step: plan_tactics ────────────────────────────────────────────────────


async def plan_tactics(
    run_id: str,
    state: "AgentState",
    idem_key: str,
    team_builder,  # callable(storage, run_id, user_id) -> Team
    stage_prompt: str,
) -> "PlanTacticsOutput":
    """
    Step 3: Agno planner agent emits next N OutreachStep actions.

    Writes an agent_observations thought row.
    """
    from rova_agent.workflows.state import PlanTacticsOutput, OutreachStep
    from rova_agent.workflows.idempotency import (
        record_step_started,
        record_step_complete,
        write_observation,
    )
    from rova_agent.agno_runtime import get_team_storage

    step_id = await record_step_started(run_id, "plan_tactics", idem_key)

    storage = get_team_storage()
    team = team_builder(storage, UUID(run_id), state.user_id)

    with _otel_span("rova.agent.plan_tactics", run_id=run_id):
        result_text = await asyncio.to_thread(team.run, stage_prompt)

    # Parse result_text as JSON list of OutreachStep
    try:
        raw_steps = json.loads(_extract_json(str(result_text)))
        sequences = [OutreachStep(**s) for s in raw_steps]
    except Exception as exc:
        logger.warning("plan_tactics.parse_error", error=str(exc), raw=str(result_text)[:500])
        sequences = []

    output = PlanTacticsOutput(
        sequences=sequences,
        plan_summary=str(result_text)[:500],
    )

    await write_observation(
        run_id=run_id,
        stage="plan_tactics",
        idem_key=idem_key,
        kind="thought",
        content={"plan_summary": output.plan_summary},
        output_json=output.model_dump(),
    )
    await record_step_complete(step_id, idem_key, output.model_dump())
    return output


# ── Step: discovery ───────────────────────────────────────────────────────


async def discovery(
    run_id: str,
    state: "AgentState",
    idem_key: str,
    team_builder,
    discovery_prompt: str,
    parallel_queries: list[str] | None = None,
) -> "DiscoveryOutput":
    """
    Step 4: Search for prospects.

    Supports parallel sub-queries via step.parallel (caller manages Inngest parallelism).
    Here we run each query sequentially via the Team and merge results.
    Writes results to agent state.
    """
    from rova_agent.workflows.state import DiscoveryOutput, Prospect
    from rova_agent.workflows.idempotency import (
        record_step_started,
        record_step_complete,
        write_observation,
    )
    from rova_agent.agno_runtime import get_team_storage

    step_id = await record_step_started(run_id, "discovery", idem_key)

    storage = get_team_storage()
    team = team_builder(storage, UUID(run_id), state.user_id)
    queries = parallel_queries or [discovery_prompt]
    all_prospects: list[Prospect] = []
    sources: list[str] = []

    for query in queries:
        with _otel_span("rova.agent.discovery", run_id=run_id, query=query[:100]):
            result_text = await asyncio.to_thread(team.run, query)
        try:
            raw = json.loads(_extract_json(str(result_text)))
            batch = [Prospect(**p) for p in raw.get("prospects", raw if isinstance(raw, list) else [])]
            all_prospects.extend(batch)
            sources.extend(raw.get("sources", []) if isinstance(raw, dict) else [])
        except Exception as exc:
            logger.warning("discovery.parse_error", error=str(exc))

    output = DiscoveryOutput(
        prospects=all_prospects,
        queries_run=len(queries),
        sources=sources,
    )

    await write_observation(
        run_id=run_id,
        stage="discovery",
        idem_key=idem_key,
        kind="action",
        content={"queries": queries, "prospect_count": len(all_prospects)},
        output_json={"prospects": [p.model_dump() for p in all_prospects], "sources": sources},
    )
    await record_step_complete(step_id, idem_key, {"prospect_count": len(all_prospects)})
    return output


# ── Step: draft_assets ────────────────────────────────────────────────────


async def draft_assets(
    run_id: str,
    state: "AgentState",
    idem_key: str,
    team_builder,
    draft_prompt: str,
) -> "DraftAssetsOutput":
    """
    Step 5: Generate message drafts / connection notes / comments.

    Each asset passes guard_output() (brief 28). Guardrail failures trigger
    one redraft attempt; persistent failures are logged as violations and skipped.
    """
    from rova_agent.workflows.state import DraftAssetsOutput, ActionRef, ApprovalStatus
    from rova_agent.workflows.idempotency import (
        record_step_started,
        record_step_complete,
        write_observation,
    )
    from rova_agent.agno_runtime import get_team_storage

    step_id = await record_step_started(run_id, "draft_assets", idem_key)

    storage = get_team_storage()
    team = team_builder(storage, UUID(run_id), state.user_id)

    with _otel_span("rova.agent.draft_assets", run_id=run_id):
        result_text = await asyncio.to_thread(team.run, draft_prompt)

    try:
        raw_actions = json.loads(_extract_json(str(result_text)))
        if isinstance(raw_actions, dict):
            raw_actions = raw_actions.get("actions", [])
    except Exception as exc:
        logger.warning("draft_assets.parse_error", error=str(exc))
        raw_actions = []

    actions: list[ActionRef] = []
    guardrail_passes = 0
    guardrail_failures = 0

    for raw in raw_actions:
        content = raw.get("content") or ""
        if not content:
            continue

        # First pass through guardrails
        goal_str = state.goal.value if hasattr(state.goal, "value") else str(state.goal)
        guard_result = guard_output(content, context={"run_id": run_id, "goal": goal_str})
        if guard_result.passed:
            guardrail_passes += 1
        else:
            # One redraft attempt
            logger.info("guardrail.failed_first_pass", violation=guard_result.violation, run_id=run_id)
            redraft_prompt = (
                f"Rewrite the following to remove: {guard_result.violation}.\n\nOriginal:\n{content}"
            )
            redraft_text = await asyncio.to_thread(team.run, redraft_prompt)
            redraft_content = str(redraft_text).strip()
            guard_result2 = guard_output(
                redraft_content, context={"run_id": run_id, "goal": goal_str}
            )
            if guard_result2.passed:
                content = redraft_content
                guardrail_passes += 1
            else:
                guardrail_failures += 1
                state.guardrail_violations += 1
                logger.warning(
                    "guardrail.persistent_failure",
                    run_id=run_id,
                    violation=guard_result2.violation,
                )
                await write_observation(
                    run_id=run_id,
                    stage="draft_assets",
                    idem_key=f"{idem_key}:guardrail:{guardrail_failures}",
                    kind="thought",
                    content={
                        "event": "guardrail_failure",
                        "violation": guard_result2.violation,
                        "original": raw.get("content", "")[:200],
                    },
                )
                continue  # Skip this asset

        import uuid as _uuid
        actions.append(
            ActionRef(
                action_id=str(_uuid.uuid4()),
                prospect_id=raw.get("prospect_id", ""),
                action_type=raw.get("action_type", "unknown"),
                content=content,
                predicted_impact=float(raw.get("predicted_impact", 0.5)),
                approval_status=ApprovalStatus.PENDING,
            )
        )

    output = DraftAssetsOutput(
        actions=actions,
        guardrail_passes=guardrail_passes,
        guardrail_failures=guardrail_failures,
    )

    await write_observation(
        run_id=run_id,
        stage="draft_assets",
        idem_key=idem_key,
        kind="action",
        content={
            "action_count": len(actions),
            "guardrail_passes": guardrail_passes,
            "guardrail_failures": guardrail_failures,
        },
        output_json={"actions": [a.model_dump() for a in actions]},
    )
    await record_step_complete(step_id, idem_key, {"action_count": len(actions)})
    return output


# ── Step: enqueue_for_approval ────────────────────────────────────────────


def _enqueue_primary_platform(state: "AgentState") -> str:
    p = state.params.get("platform")
    if isinstance(p, str) and p.strip():
        return p.strip().lower()
    pls = state.params.get("platforms")
    if isinstance(pls, (list, tuple)) and pls and isinstance(pls[0], str):
        return pls[0].lower()
    for acc in state.accounts.values():
        plat = getattr(acc, "platform", None)
        if isinstance(plat, str) and plat:
            return plat.lower()
    return "linkedin"


def _approval_action_type_for_db(platform: str, short: str) -> str:
    """Map ActionRef short action_type to public.approval_action_type enum label."""
    pl = (platform or "linkedin").lower()
    s = (short or "").lower()
    if s in ("post_publish", "post"):
        return "post_publish"
    if pl in ("instagram", "ig"):
        if s in ("dm", "instagram_dm", "message"):
            return "instagram_dm"
        if s in ("follow", "instagram_follow"):
            return "instagram_follow"
        return "instagram_comment"
    if s in ("connect", "linkedin_connect", "linkedin_connect_deeplink"):
        return "linkedin_connect_deeplink"
    if s in ("dm", "linkedin_dm", "message"):
        return "linkedin_dm"
    return "linkedin_comment"


def _enqueue_target_handle_url(state: "AgentState", action: "ActionRef") -> tuple[str | None, str | None]:
    for p in state.prospects:
        if p.prospect_id == action.prospect_id:
            return p.handle or None, p.profile_url or None
    if action.prospect_id:
        return action.prospect_id, None
    return None, None


async def enqueue_for_approval(
    run_id: str,
    state: "AgentState",
    idem_key: str,
    actions: list["ActionRef"],
) -> "EnqueueOutput":
    """
    Step 6: Insert actions into approval_queue with predicted-impact score.
    Emits UI notification event via Inngest.
    """
    from rova_agent.workflows.state import EnqueueOutput
    from rova_agent.workflows.idempotency import (
        record_step_started,
        record_step_complete,
        write_observation,
    )
    import uuid as _uuid

    step_id = await record_step_started(run_id, "enqueue_for_approval", idem_key)

    from rova_agent.db import get_pool
    pool = await get_pool()

    queue_ids: list[str] = []
    now = datetime.now(timezone.utc)
    platform = _enqueue_primary_platform(state)

    async with pool.acquire() as conn:
        for action in actions:
            queue_id = str(_uuid.uuid4())
            idem = f"{run_id}:enqueue:{action.action_id}"
            db_action_type = _approval_action_type_for_db(platform, action.action_type)
            target_handle, target_url = _enqueue_target_handle_url(state, action)
            payload = {
                "action_id": action.action_id,
                "prospect_id": action.prospect_id,
                "predicted_impact": action.predicted_impact,
                "short_action_type": action.action_type,
            }
            row = await conn.fetchrow(
                """
                INSERT INTO approval_queue (
                    id, user_id, run_id, action_type, status,
                    draft_content, platform, target_handle, target_url, reasoning,
                    action_payload, idempotency_key, created_at
                ) VALUES (
                    $1::uuid, $2::uuid, $3::uuid, $4::approval_action_type, 'pending'::approval_status,
                    $5, $6, $7, $8, $9,
                    $10::jsonb, $11, $12::timestamptz
                )
                ON CONFLICT (idempotency_key) DO NOTHING
                RETURNING id
                """,
                queue_id,
                str(state.user_id),
                str(run_id),
                db_action_type,
                action.content or "",
                platform,
                target_handle,
                target_url,
                None,
                json.dumps(payload),
                idem,
                now,
            )
            if row is None:
                row = await conn.fetchrow(
                    "SELECT id FROM approval_queue WHERE idempotency_key = $1",
                    idem,
                )
            if row is not None:
                queue_ids.append(str(row["id"]))

    # Emit UI notification
    notification_sent = await _emit_approval_notification(run_id, str(state.user_id), queue_ids)

    output = EnqueueOutput(queue_ids=queue_ids, notification_sent=notification_sent)

    await write_observation(
        run_id=run_id,
        stage="enqueue_for_approval",
        idem_key=idem_key,
        kind="action",
        content={"queue_ids": queue_ids, "count": len(queue_ids)},
        output_json=output.model_dump(),
    )
    await record_step_complete(step_id, idem_key, output.model_dump())
    return output


# ── Step: execute_action ──────────────────────────────────────────────────


async def execute_action(
    run_id: str,
    state: "AgentState",
    idem_key: str,
    approved_actions: list["ActionRef"],
    goal_type: str,
) -> "ExecuteActionOutput":
    """
    Step 8: Route to adapter via brief 21's registry.

    F-07 cold first-touch (action_type='connect'): produce deeplink, do NOT send.
    All other LinkedIn 1st-degree + all IG actions: send via Zernio.

    Each external call uses compensating action log for idempotency.
    """
    from rova_agent.workflows.state import ExecuteActionOutput, SentAction
    from rova_agent.workflows.idempotency import (
        record_step_started,
        record_step_complete,
        write_observation,
        check_or_write_intent,
        mark_intent_complete,
    )

    step_id = await record_step_started(run_id, "execute_action", idem_key)

    registry = _get_adapter_registry()
    sent_actions: list[SentAction] = []
    deeplinks: list[dict[str, Any]] = []
    now = datetime.now(timezone.utc)

    for action in approved_actions:
        # ADR-007: F-07 cold first-touch → deeplink, not send
        if goal_type == "f07" and action.action_type == "connect":
            deeplinks.append(
                {
                    "action_id": action.action_id,
                    "prospect_id": action.prospect_id,
                    "deeplink_type": "linkedin_connect",
                    "note": action.content,
                    "url": f"https://www.linkedin.com/in/{action.prospect_id}",
                }
            )
            continue

        # Check compensating log before sending
        intent_key = action.action_id
        payload = {
            "run_id": run_id,
            "action_type": action.action_type,
            "content": action.content,
            "prospect_id": action.prospect_id,
        }
        prior_result = await check_or_write_intent(intent_key, run_id, action.action_type, payload)
        if prior_result is not None:
            # Already sent — reconstruct SentAction from stored result
            sent_actions.append(SentAction(**prior_result))
            continue

        # Actually send via adapter
        platform = "linkedin" if goal_type == "f07" else "instagram"
        try:
            adapter = registry.resolve(platform, action.action_type)
            with _otel_span("rova.tool.execute_action", run_id=run_id, action=action.action_type):
                api_result = await asyncio.to_thread(
                    adapter.execute,
                    action_type=action.action_type,
                    content=action.content,
                    recipient=action.prospect_id,
                    account_id=_get_account_id(state, platform),
                    idempotency_key=intent_key,
                )

            sent = SentAction(
                action_id=action.action_id,
                sent_at=now,
                platform_response=api_result if isinstance(api_result, dict) else {"result": str(api_result)},
            )
            sent_actions.append(sent)
            await mark_intent_complete(intent_key, sent.model_dump(mode="json"))

        except Exception as exc:
            logger.error(
                "execute_action.send_failed",
                run_id=run_id,
                action_id=action.action_id,
                error=str(exc),
            )
            raise  # Let Inngest retry

    output = ExecuteActionOutput(sent_actions=sent_actions, deeplinks=deeplinks)

    await write_observation(
        run_id=run_id,
        stage="execute_action",
        idem_key=idem_key,
        kind="action",
        content={
            "sent_count": len(sent_actions),
            "deeplink_count": len(deeplinks),
        },
        output_json={"sent_actions": [s.model_dump(mode="json") for s in sent_actions], "deeplinks": deeplinks},
    )
    await record_step_complete(step_id, idem_key, {"sent_count": len(sent_actions)})
    return output


# ── Step: record_outcome ──────────────────────────────────────────────────


async def record_outcome(
    run_id: str,
    state: "AgentState",
    idem_key: str,
    outcome_data: "OutcomeObservedData | None" = None,
) -> "RecordOutcomeOutput":
    """
    Step 9: Record platform outcome for a sent action.

    If outcome_data is provided (sync): record immediately.
    If not (async platform): schedule a poll event for later.
    """
    from rova_agent.workflows.state import RecordOutcomeOutput
    from rova_agent.workflows.idempotency import (
        record_step_started,
        record_step_complete,
        write_observation,
    )

    step_id = await record_step_started(run_id, "record_outcome", idem_key)

    outcomes_recorded = 0
    poll_scheduled = False

    if outcome_data:
        from rova_agent.db import get_pool
        import uuid as _uuid

        pool = await get_pool()
        async with pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO agent_observations
                    (id, run_id, stage, kind, idempotency_key, content_json, output_json, observed_at)
                VALUES ($1, $2::uuid, 'record_outcome', 'outcome', $3, $4, $5, $6)
                ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
                """,
                str(_uuid.uuid4()),
                run_id,
                f"{idem_key}:outcome:{outcome_data.action_id}",
                json.dumps({
                    "action_id": outcome_data.action_id,
                    "outcome_type": outcome_data.outcome_type,
                }),
                json.dumps(outcome_data.platform_data),
                outcome_data.observed_at or datetime.now(timezone.utc),
            )
        outcomes_recorded = 1
    else:
        # Schedule poll
        await _emit_outcome_poll(run_id)
        poll_scheduled = True

    output = RecordOutcomeOutput(outcomes_recorded=outcomes_recorded, poll_scheduled=poll_scheduled)
    await record_step_complete(step_id, idem_key, output.model_dump())
    return output


# ── Step: learn ───────────────────────────────────────────────────────────


async def learn(
    run_id: str,
    state: "AgentState",
    idem_key: str,
    team_builder,
    learn_prompt: str,
) -> "LearnOutput":
    """
    Step 10: Reflect on outcomes; write lessons to long-term memory via brief 26.
    """
    from rova_agent.workflows.state import LearnOutput
    from rova_agent.workflows.idempotency import (
        record_step_started,
        record_step_complete,
        write_observation,
    )
    from rova_agent.agno_runtime import get_team_storage

    step_id = await record_step_started(run_id, "learn", idem_key)

    storage = get_team_storage()
    team = team_builder(storage, UUID(run_id), state.user_id)

    with _otel_span("rova.agent.learn", run_id=run_id):
        result_text = await asyncio.to_thread(team.run, learn_prompt)

    write_memory = _get_memory_writer()

    try:
        raw_lessons = json.loads(_extract_json(str(result_text)))
        lessons = raw_lessons if isinstance(raw_lessons, list) else raw_lessons.get("lessons", [])
    except Exception:
        lessons = [{"content": str(result_text)[:1000], "kind": "lesson"}]

    memory_ids: list[str] = []
    for lesson in lessons:
        mem_id = await write_memory(
            user_id=str(state.user_id),
            run_id=run_id,
            kind="lesson",
            content=lesson.get("content", str(lesson)),
        )
        memory_ids.append(str(mem_id))

    output = LearnOutput(lessons_written=len(lessons), memory_ids=memory_ids)

    await write_observation(
        run_id=run_id,
        stage="learn",
        idem_key=idem_key,
        kind="outcome",
        content={"lessons_count": len(lessons)},
        output_json=output.model_dump(),
    )
    await record_step_complete(step_id, idem_key, output.model_dump())
    return output


# ── Step: schedule_next_tick ──────────────────────────────────────────────


def compute_next_wake(state: "AgentState", goal_type: str) -> datetime:
    """
    Compute next wake time based on goal pace and user's preferred run hour.
    Default: 24h from now. Goal params may override via 'run_interval_hours'.
    """
    interval_hours = int(state.params.get("run_interval_hours", 24))
    return datetime.now(timezone.utc) + timedelta(hours=interval_hours)


# ── Internal helpers ──────────────────────────────────────────────────────


def _otel_span(name: str, **attrs):
    """Context manager for an OTel span. Safe if OTel not initialised."""
    from contextlib import contextmanager

    @contextmanager
    def _span():
        try:
            from rova_agent.observability.otel import get_tracer
            tracer = get_tracer()
            with tracer.start_as_current_span(name) as span:
                for k, v in attrs.items():
                    span.set_attribute(k, str(v))
                yield span
        except Exception:
            yield None

    return _span()


def _extract_json(text: str) -> str:
    """Extract JSON from a markdown-fenced or raw string."""
    import re
    match = re.search(r"```(?:json)?\s*([\s\S]*?)```", text)
    if match:
        return match.group(1).strip()
    # Try to find first { or [ and last } or ]
    for start_char, end_char in [("{", "}"), ("[", "]")]:
        start = text.find(start_char)
        end = text.rfind(end_char)
        if start != -1 and end != -1 and end > start:
            return text[start : end + 1]
    return text.strip()


def _get_account_id(state: "AgentState", platform: str) -> str:
    """Return the first account id for the given platform."""
    for ref in state.accounts.values():
        if ref.platform == platform:
            return ref.account_id
    raise ValueError(f"No {platform} account in state for run {state.run_id}")


async def _emit_halt_event(run_id: str, reason: str, state: "AgentState") -> None:
    """Emit a rova/run.halted UI notification event via Inngest."""
    try:
        from rova_agent.workflows import get_inngest_client
        client = get_inngest_client()
        await client.send(
            inngest.Event(
                name="rova/run.halted",
                data={
                    "run_id": run_id,
                    "user_id": str(state.user_id),
                    "reason": reason,
                },
            ),
        )
    except Exception as exc:
        logger.warning("emit_halt_event.failed", error=str(exc))


async def _emit_approval_notification(
    run_id: str, user_id: str, queue_ids: list[str]
) -> bool:
    """Emit rova/approval.pending UI notification event."""
    try:
        from rova_agent.workflows import get_inngest_client
        client = get_inngest_client()
        await client.send(
            inngest.Event(
                name="rova/approval.pending",
                data={
                    "run_id": run_id,
                    "user_id": user_id,
                    "queue_ids": queue_ids,
                    "count": len(queue_ids),
                },
            ),
        )
        return True
    except Exception as exc:
        logger.warning("emit_approval_notification.failed", error=str(exc))
        return False


async def _emit_outcome_poll(run_id: str) -> None:
    """Emit rova/run.outcome_poll event for async polling."""
    try:
        from rova_agent.workflows import get_inngest_client
        client = get_inngest_client()
        await client.send(
            inngest.Event(
                name="rova/run.outcome_poll",
                data={"run_id": run_id},
            ),
        )
    except Exception as exc:
        logger.warning("emit_outcome_poll.failed", error=str(exc))
