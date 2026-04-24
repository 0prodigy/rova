"""
F-07 LinkedIn interview goal — Inngest durable function.

Topology (per ADR-002 / 11-agent-runtime.md §2):
  goal.activated / goal.tick  → rehydrate → preflight → plan_tactics
  → discover_prospects → draft_warmup_actions → draft_connection_notes
  → enqueue_for_approval → wait_for_approval (72h timeout)
  → execute_action → record_outcome → learn → schedule_next_tick

ADR-007: cold first-touch connect requests are deeplinks, not automated sends.
All warm-up and follow-up actions (like, comment, DM) are sent via Zernio.
"""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

import inngest
import structlog

from rova_agent.workflows.state import (
    AgentState,
    ApprovalDecidedData,
    GoalType,
    RunStatus,
)

logger = structlog.get_logger(__name__)

# ── Retry config ──────────────────────────────────────────────────────────

_RETRY_CONFIG = 3  # Inngest 0.4.x accepts an int

# ── Team builder ──────────────────────────────────────────────────────────


def build_f07_team(storage: Any, run_id: UUID, user_id: Any) -> Any:
    """
    Build the F-07 Agno Team with session_id=run_id.
    Delegates to rova_agent.agents.f07.team.build_f07_team (brief 24).

    Tools come from rova_agent.tools (brief 22).
    Prompts come from rova_agent.prompts (brief 23).
    Storage is passed through so tests can inject mocks.
    """
    from rova_agent.agents.f07.team import build_f07_team as _build_team
    return _build_team(user_id=user_id, run_id=run_id, storage=storage)


# ── Stage prompt builders ─────────────────────────────────────────────────


def _build_plan_prompt(state: AgentState) -> str:
    return (
        f"User goal: Land a software engineering interview. "
        f"Target role: {state.params.get('target_role', 'Software Engineer')}. "
        f"Target companies: {state.params.get('target_companies', 'any relevant')}. "
        f"Tick: {state.tick}. "
        "Produce an OutreachStep[] plan as JSON. "
        "Steps should include: like recent posts, warm comment, "
        "connection note (200 chars max), follow-up DM day 4/8/14. "
        "Return JSON array of OutreachStep objects."
    )


def _build_discover_prompt(state: AgentState) -> list[str]:
    """Return one or more parallel discovery queries."""
    target_role = state.params.get("target_role", "Software Engineer")
    target_companies = state.params.get("target_companies", "")
    existing_prospect_ids = {p.prospect_id for p in state.prospects}

    queries = [
        (
            f"Find LinkedIn recruiters and hiring managers at {target_companies or 'relevant tech companies'} "
            f"who hire {target_role}s. "
            f"Exclude these already-found profiles: {list(existing_prospect_ids)[:20]}. "
            "Return JSON: {\"prospects\": [...Prospect objects...], \"sources\": [...urls...]}."
        )
    ]
    return queries


def _build_draft_warmup_prompt(state: AgentState) -> str:
    prospects_json = json.dumps([p.model_dump() for p in state.prospects[:10]])
    return (
        f"Draft warm-up actions for these prospects: {prospects_json}. "
        "For each: one LinkedIn like on their most recent post, "
        "one thoughtful 2-sentence comment. "
        "Return JSON array of ActionRef objects with action_type in ['like','comment']."
    )


def _build_draft_connect_prompt(state: AgentState) -> str:
    prospects_json = json.dumps([p.model_dump() for p in state.prospects[:10]])
    return (
        f"Draft LinkedIn connection notes for these prospects: {prospects_json}. "
        "Each note must be under 200 characters. Personalise using their role and recent activity. "
        "Return JSON array of ActionRef objects with action_type='connect'. "
        "These are DEEPLINKS only — the user will send them manually."
    )


def _build_follow_up_prompt(state: AgentState, day: int) -> str:
    accepted = [a for a in state.sent_actions if a.outcome == "accepted"]
    return (
        f"Draft day-{day} follow-up DMs for these accepted connections: "
        f"{json.dumps([a.model_dump(mode='json') for a in accepted[:5]])}. "
        f"Day {day} message should be warm, brief, and move toward a conversation about opportunities. "
        "Return JSON array of ActionRef objects with action_type='dm'."
    )


def _build_learn_prompt(state: AgentState) -> str:
    outcomes = [a.model_dump(mode="json") for a in state.sent_actions if a.outcome]
    return (
        f"Review these outreach outcomes: {json.dumps(outcomes[:20])}. "
        "Extract 3-5 lessons about what messaging and targeting worked best. "
        "Return JSON: {\"lessons\": [{\"content\": \"...\", \"kind\": \"lesson\"}, ...]}"
    )


# ── Stage discovery queries ───────────────────────────────────────────────


def get_discovery_queries(state: AgentState) -> list[str]:
    """Return parallel discovery queries for F-07."""
    return _build_discover_prompt(state)


# ── Inngest function registration ─────────────────────────────────────────


def register_f07_functions(client: inngest.Inngest) -> list[Any]:
    """Register all F-07 Inngest functions and return them for serve()."""

    @client.create_function(
        fn_id="f07-goal-run",
        trigger=inngest.TriggerEvent(event="rova/goal.activated"),
        retries=_RETRY_CONFIG,
    )
    async def f07_run(ctx: inngest.Context, step: inngest.Step) -> dict[str, Any]:
        """
        Main F-07 goal loop function.
        Dispatches to stage-specific step bodies based on event data.
        """
        event_data = ctx.event.data
        run_id: str = event_data["run_id"]
        stage: str = event_data.get("stage", "prerequisites_check")
        attempt: int = ctx.attempt

        # Guard: only handle F-07 events
        if event_data.get("goal") != GoalType.F07_LINKEDIN_INTERVIEW.value:
            return {"skipped": True, "reason": "not f07"}

        logger.info("f07_run.dispatch", run_id=run_id, stage=stage, attempt=attempt)

        try:
            return await _f07_run_inner(ctx, step, event_data, run_id, stage, attempt)
        except Exception as exc:
            import traceback as _tb
            logger.error("f07_run.exception", run_id=run_id, stage=stage, error=str(exc), traceback=_tb.format_exc())
            raise

    async def _f07_run_inner(ctx, step, event_data, run_id, stage, attempt):
        # ── Step 1: Rehydrate ─────────────────────────────────────────────
        rehydrate_result = await _rehydrate_step(run_id, stage, attempt)

        if rehydrate_result.get("already_done"):
            return rehydrate_result.get("prior_result", {})

        state = AgentState.model_validate(rehydrate_result["state"])
        idem_key: str = rehydrate_result["idem_key"]

        # ── Stage dispatch ────────────────────────────────────────────────
        if stage == "prerequisites_check":
            result = await _preflight_step(run_id, state, idem_key, "f07")
            if not result["passed"]:
                # Halt — emit UI card, stop here
                return {"halted": True, "reason": result.get("halt_reason")}
            await _emit_stage_done(run_id, "strategy_plan", event_data)

        elif stage == "strategy_plan":
            result = await _plan_step(run_id, state, idem_key)
            # Persist updated sequences to state
            await _update_state_sequences(run_id, result.get("sequences", []))
            await _emit_stage_done(run_id, "discover_prospects", event_data)

        elif stage == "discover_prospects":
            queries = get_discovery_queries(state)
            # Parallel discovery across queries (Inngest step.parallel not available
            # in async context — run sequentially and merge)
            if len(queries) > 1:
                all_prospects = []
                for i, q in enumerate(queries):
                    sub_result = await _discovery_subquery(run_id, state, idem_key, i, q)
                    all_prospects.extend(sub_result.get("prospects", []))
            else:
                result = await _discovery_step(run_id, state, idem_key, queries)
                all_prospects = result.get("prospects", [])

            await _update_state_prospects(run_id, all_prospects)
            await _emit_stage_done(run_id, "draft_warmup_actions", event_data)

        elif stage == "draft_warmup_actions":
            result = await _draft_warmup_step(run_id, state, idem_key)
            await _update_state_pending_actions(run_id, result.get("actions", []))
            await _emit_stage_done(run_id, "draft_connection_notes", event_data)

        elif stage == "draft_connection_notes":
            result = await _draft_connect_step(run_id, state, idem_key)
            await _update_state_pending_actions(run_id, result.get("actions", []), append=True)
            await _emit_stage_done(run_id, "enqueue_for_approval", event_data)

        elif stage == "enqueue_for_approval":
            result = await _enqueue_step(run_id, state, idem_key)
            # Transition to waiting_approval
            await _set_run_status(run_id, RunStatus.WAITING_APPROVAL)
            await _emit_stage_done(run_id, "wait_for_approval", event_data)

        elif stage == "wait_for_approval":
            # wait_for_event with 72h timeout
            approval_event = await step.wait_for_event(
                "wait_approval",
                event="rova/approval.decided",
                match="data.run_id",
                timeout="72h",
            )
            if approval_event is None:
                # Timeout — check user's trust_threshold
                trust = state.params.get("trust_threshold", "manual")
                if trust == "auto":
                    await _emit_stage_done(run_id, "execute_action", event_data)
                else:
                    # Re-surface notification; stay in waiting state
                    await _re_surface_approval(run_id, str(state.user_id))
                    return {"status": "approval_timeout_resurface"}
            else:
                decision = approval_event["data"].get("decision")
                if decision == "approved":
                    await _emit_stage_done(run_id, "execute_action", event_data)
                else:
                    # Rejected
                    await _set_run_status(run_id, RunStatus.PAUSED)
                    return {"status": "approval_rejected", "reason": approval_event["data"].get("reason")}

        elif stage == "execute_action":
            result = await _execute_step(run_id, state, idem_key, "f07")
            await _emit_stage_done(run_id, "record_outcome", event_data)

        elif stage in ("follow_up_day4", "follow_up_day8", "follow_up_day14"):
            day_map = {"follow_up_day4": 4, "follow_up_day8": 8, "follow_up_day14": 14}
            day = day_map[stage]

            next_wake = state.next_wake_at or (datetime.now(timezone.utc) + timedelta(days=1))
            await step.sleep_until("sleep_until_followup", next_wake.isoformat())

            result = await _follow_up_step(run_id, state, idem_key, day)
            next_stage = {4: "follow_up_day8", 8: "follow_up_day14", 14: "record_outcome"}[day]
            await _emit_stage_done(run_id, next_stage, event_data)

        elif stage == "record_outcome":
            result = await _record_outcome_step(run_id, state, idem_key)
            await _emit_stage_done(run_id, "learn", event_data)

        elif stage == "learn":
            result = await _learn_step(run_id, state, idem_key)
            await _emit_stage_done(run_id, "schedule_next_tick", event_data)

        elif stage == "schedule_next_tick":
            from rova_agent.workflows.goal_loop import compute_next_wake
            next_wake = compute_next_wake(state, "f07")
            await step.sleep_until("next_tick_sleep", next_wake.isoformat())
            await _increment_tick(run_id)
            await _emit_goal_tick(run_id, str(state.user_id), GoalType.F07_LINKEDIN_INTERVIEW)

        elif stage == "weekly_report":
            await _weekly_report_step(run_id, state, idem_key)

        return {"run_id": run_id, "stage": stage, "status": "dispatched"}

    @client.create_function(
        fn_id="f07-goal-tick",
        trigger=inngest.TriggerEvent(event="rova/goal.tick"),
        retries=_RETRY_CONFIG,
    )
    async def f07_tick(ctx: inngest.Context, step: inngest.Step) -> dict[str, Any]:
        """Re-evaluate plan vs progress on daily tick."""
        event_data = ctx.event.data
        if event_data.get("goal") != GoalType.F07_LINKEDIN_INTERVIEW.value:
            return {"skipped": True}

        run_id: str = event_data["run_id"]
        # Emit a goal.activated with stage=prerequisites_check to re-run the loop
        await _emit_stage_done(run_id, "prerequisites_check", {
            "run_id": run_id,
            "user_id": event_data["user_id"],
            "goal": GoalType.F07_LINKEDIN_INTERVIEW.value,
        })
        return {"run_id": run_id, "tick": event_data.get("tick", 0)}

    return [f07_run, f07_tick]


# ── Step body wrappers (async) ────────────────────────────────────────────
# Each wrapper re-imports from goal_loop to keep the Inngest step lambda clean.

async def _rehydrate_step(run_id: str, stage: str, attempt: int) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import rehydrate_session
    return await rehydrate_session(run_id, stage, attempt, "f07")


async def _preflight_step(run_id: str, state: AgentState, idem_key: str, goal_type: str) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import preflight_checks
    result = await preflight_checks(run_id, state, idem_key, goal_type)
    return result.model_dump()


async def _plan_step(run_id: str, state: AgentState, idem_key: str) -> dict[str, Any]:
    """Plan tactics via the F-07 Agno Team (handlers.run_tick)."""
    from rova_agent.agents.f07.handlers import run_tick
    prompt = _build_plan_prompt(state)
    result = await run_tick(
        user_id=state.user_id,
        goal_id=state.run_id,
        run_id=run_id,
        stage="strategy_plan",
        stage_prompt=prompt,
    )
    if not result.passed_preflight:
        return {"passed": False, "halt_reason": result.halt_reason, "sequences": []}
    # Parse OutreachStep[] from team output; fall back to goal_loop for parsing
    from rova_agent.workflows.goal_loop import plan_tactics, _extract_json  # type: ignore[attr-defined]
    try:
        import json as _json
        raw = _json.loads(_extract_json(result.team_output))
        sequences = raw if isinstance(raw, list) else raw.get("sequences", [])
    except Exception:
        sequences = []
    return {"passed": True, "sequences": sequences, "plan_summary": result.team_output[:500]}


async def _discovery_step(
    run_id: str, state: AgentState, idem_key: str, queries: list[str]
) -> dict[str, Any]:
    """Discover prospects via the F-07 Agno Team (handlers.run_tick)."""
    from rova_agent.agents.f07.handlers import run_tick
    prompt = queries[0] if queries else _build_discover_prompt(state)[0]
    result = await run_tick(
        user_id=state.user_id,
        goal_id=state.run_id,
        run_id=run_id,
        stage="discover_prospects",
        stage_prompt=prompt,
    )
    if not result.passed_preflight:
        return {"passed": False, "halt_reason": result.halt_reason, "prospects": []}
    from rova_agent.workflows.goal_loop import _extract_json  # type: ignore[attr-defined]
    try:
        import json as _json
        raw = _json.loads(_extract_json(result.team_output))
        prospects = raw.get("prospects", raw) if isinstance(raw, dict) else raw
        if not isinstance(prospects, list):
            prospects = []
    except Exception:
        prospects = []
    return {"passed": True, "prospects": prospects, "sources": []}


async def _discovery_subquery(
    run_id: str, state: AgentState, idem_key: str, idx: int, query: str
) -> dict[str, Any]:
    """Single sub-query for parallel discovery (delegates to _discovery_step)."""
    return await _discovery_step(run_id, state, idem_key, [query])


async def _draft_warmup_step(run_id: str, state: AgentState, idem_key: str) -> dict[str, Any]:
    """Draft warm-up actions via the F-07 Agno Team (handlers.run_tick)."""
    from rova_agent.agents.f07.handlers import run_tick
    prompt = _build_draft_warmup_prompt(state)
    result = await run_tick(
        user_id=state.user_id,
        goal_id=state.run_id,
        run_id=run_id,
        stage="draft_warmup_actions",
        stage_prompt=prompt,
    )
    if not result.passed_preflight:
        return {"passed": False, "halt_reason": result.halt_reason, "actions": []}
    from rova_agent.workflows.goal_loop import _extract_json  # type: ignore[attr-defined]
    try:
        import json as _json
        raw = _json.loads(_extract_json(result.team_output))
        actions = raw if isinstance(raw, list) else raw.get("actions", [])
    except Exception:
        actions = []
    return {"passed": True, "actions": actions}


async def _draft_connect_step(run_id: str, state: AgentState, idem_key: str) -> dict[str, Any]:
    """Draft connection notes via the F-07 Agno Team (handlers.run_tick)."""
    from rova_agent.agents.f07.handlers import run_tick
    prompt = _build_draft_connect_prompt(state)
    result = await run_tick(
        user_id=state.user_id,
        goal_id=state.run_id,
        run_id=run_id,
        stage="draft_connection_notes",
        stage_prompt=prompt,
    )
    if not result.passed_preflight:
        return {"passed": False, "halt_reason": result.halt_reason, "actions": []}
    from rova_agent.workflows.goal_loop import _extract_json  # type: ignore[attr-defined]
    try:
        import json as _json
        raw = _json.loads(_extract_json(result.team_output))
        actions = raw if isinstance(raw, list) else raw.get("actions", [])
    except Exception:
        actions = []
    return {"passed": True, "actions": actions}


async def _enqueue_step(run_id: str, state: AgentState, idem_key: str) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import enqueue_for_approval
    result = await enqueue_for_approval(run_id, state, idem_key, state.pending_actions)
    return result.model_dump()


async def _execute_step(
    run_id: str, state: AgentState, idem_key: str, goal_type: str
) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import execute_action
    result = await execute_action(run_id, state, idem_key, state.pending_actions, goal_type)
    return result.model_dump(mode="json")


async def _follow_up_step(
    run_id: str, state: AgentState, idem_key: str, day: int
) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import draft_assets, enqueue_for_approval
    prompt = _build_follow_up_prompt(state, day)
    fu_idem = f"{idem_key}:followup:{day}"
    draft_result = await draft_assets(run_id, state, fu_idem, build_f07_team, prompt)
    enqueue_result = await enqueue_for_approval(run_id, state, f"{fu_idem}:enqueue", draft_result.actions)
    return {"draft": draft_result.model_dump(), "enqueue": enqueue_result.model_dump()}


async def _record_outcome_step(run_id: str, state: AgentState, idem_key: str) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import record_outcome
    result = await record_outcome(run_id, state, idem_key)
    return result.model_dump()


async def _learn_step(run_id: str, state: AgentState, idem_key: str) -> dict[str, Any]:
    """Reflect + write lessons to long-term memory via the F-07 Agno Team (handlers.run_tick)."""
    from rova_agent.agents.f07.handlers import run_tick
    prompt = _build_learn_prompt(state)
    result = await run_tick(
        user_id=state.user_id,
        goal_id=state.run_id,
        run_id=run_id,
        stage="learn",
        stage_prompt=prompt,
    )
    if not result.passed_preflight:
        return {"passed": False, "halt_reason": result.halt_reason, "lessons_written": 0, "memory_ids": []}
    return {
        "passed": True,
        "lessons_written": 1,
        "memory_ids": [result.observation_id] if result.observation_id else [],
        "output": result.team_output[:500],
    }


async def _weekly_report_step(run_id: str, state: AgentState, idem_key: str) -> dict[str, Any]:
    """Generate and store weekly report."""
    from rova_agent.workflows.idempotency import record_step_started, record_step_complete, write_observation
    step_id = await record_step_started(run_id, "weekly_report", idem_key)
    report_summary = f"Weekly report for run {run_id}, tick {state.tick}"
    await write_observation(
        run_id=run_id,
        stage="weekly_report",
        idem_key=idem_key,
        kind="outcome",
        content={"report": report_summary},
    )
    await record_step_complete(step_id, idem_key, {"report": report_summary})
    return {"report": report_summary}


# ── State update helpers ──────────────────────────────────────────────────


async def _update_state_sequences(run_id: str, sequences: list[dict]) -> None:
    state = await _load_state(run_id)
    from rova_agent.workflows.state import OutreachStep
    state.sequences = [OutreachStep(**s) for s in sequences]
    from rova_agent.workflows.goal_loop import persist_agent_state
    await persist_agent_state(state)


async def _update_state_prospects(run_id: str, prospects: list[dict]) -> None:
    state = await _load_state(run_id)
    from rova_agent.workflows.state import Prospect
    existing_ids = {p.prospect_id for p in state.prospects}
    new_prospects = [Prospect(**p) for p in prospects if p.get("prospect_id") not in existing_ids]
    state.prospects.extend(new_prospects)
    state.prospects_total = len(state.prospects)
    from rova_agent.workflows.goal_loop import persist_agent_state
    await persist_agent_state(state)


async def _update_state_pending_actions(run_id: str, actions: list[dict], append: bool = False) -> None:
    from rova_agent.workflows.state import ActionRef
    state = await _load_state(run_id)
    new_actions = [ActionRef(**a) for a in actions]
    if append:
        state.pending_actions.extend(new_actions)
    else:
        state.pending_actions = new_actions
    from rova_agent.workflows.goal_loop import persist_agent_state
    await persist_agent_state(state)


async def _set_run_status(run_id: str, status: RunStatus) -> None:
    state = await _load_state(run_id)
    state.status = status
    from rova_agent.workflows.goal_loop import persist_agent_state
    await persist_agent_state(state)


async def _increment_tick(run_id: str) -> None:
    state = await _load_state(run_id)
    state.tick += 1
    from rova_agent.workflows.goal_loop import persist_agent_state
    await persist_agent_state(state)


async def _load_state(run_id: str) -> AgentState:
    from rova_agent.workflows.goal_loop import load_agent_state
    return await load_agent_state(run_id)


# ── Event emission helpers ────────────────────────────────────────────────


async def _emit_stage_done(run_id: str, next_stage: str, event_data: dict) -> None:
    """Emit rova/goal.activated with the next stage to drive the loop forward."""
    from rova_agent.workflows import get_inngest_client
    client = get_inngest_client()
    await client.send(
        inngest.Event(
            name="rova/goal.activated",
            id=f"{run_id}:{next_stage}:dispatch",
            data={**event_data, "stage": next_stage},
        ),
    )


async def _emit_goal_tick(run_id: str, user_id: str, goal: GoalType) -> None:
    from rova_agent.workflows import get_inngest_client
    client = get_inngest_client()
    await client.send(
        inngest.Event(
            name="rova/goal.tick",
            id=f"{run_id}:tick:next",
            data={"run_id": run_id, "user_id": user_id, "goal": goal.value},
        ),
    )


async def _re_surface_approval(run_id: str, user_id: str) -> None:
    """Re-surface approval notification after timeout."""
    from rova_agent.workflows import get_inngest_client
    client = get_inngest_client()
    await client.send(
        inngest.Event(
            name="rova/approval.resurface",
            data={"run_id": run_id, "user_id": user_id},
        ),
    )
