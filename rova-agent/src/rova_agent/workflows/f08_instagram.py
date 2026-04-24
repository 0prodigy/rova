"""
F-08 Instagram brand collab goal — Inngest durable function.

Same structural shape as F-07; different tools, prompts, and stage cadence:
  - discover_prospects → brand/creator search via Instagram tools
  - draft_warmup_actions → follow + like last 2 posts + thoughtful comment
  - No deeplink leg; all DMs sent via Zernio (zernio_send_dm)
  - Follow-up cadence: day 2 / 5 / 10
  - outcome_ingest → Meta Graph provider for Instagram analytics (ADR-006)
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
    GoalType,
    RunStatus,
)

logger = structlog.get_logger(__name__)

_RETRY_CONFIG = 3  # Inngest 0.4.x accepts an int


# ── Team builder ──────────────────────────────────────────────────────────


def build_f08_team(storage: Any, run_id: UUID, user_id: Any) -> Any:
    """
    Build the F-08 Agno Team with session_id=run_id.
    """
    from agno.agent import Agent  # type: ignore[import-untyped]
    from agno.team import Team  # type: ignore[import-untyped]
    from agno.models.google import Gemini  # type: ignore[import-untyped]

    try:
        from rova_agent.tools import (  # type: ignore[import]
            search_web,
            scrape_url,
            memory_read,
            llm_draft,
            guardrail_check,
            approval_enqueue,
            memory_write,
            zernio_follow,
            zernio_like,
            zernio_comment,
            zernio_send_dm,
        )
    except ImportError as exc:
        raise ImportError(
            f"rova_agent.tools (brief 22) is not deployed: {exc}"
        ) from exc

    try:
        from rova_agent.prompts import load_prompt  # type: ignore[import]
    except ImportError as exc:
        raise ImportError(
            f"rova_agent.prompts (brief 23) is not deployed: {exc}"
        ) from exc

    model = Gemini(id="gemini-2.0-flash")

    discoverer = Agent(
        name="Brand Discoverer",
        model=model,
        tools=[search_web, scrape_url, memory_read],
        description="Finds brand accounts and creators for Instagram collab opportunities.",
        instructions=load_prompt("goals/f08_instagram_collab/discoverer"),
    )
    drafter = Agent(
        name="Collab Drafter",
        model=model,
        tools=[llm_draft, guardrail_check, memory_read],
        description="Writes personalised follow-up comments and DMs for brand collaboration.",
        instructions=load_prompt("goals/f08_instagram_collab/drafter"),
    )
    actor = Agent(
        name="Engagement Actor",
        model=model,
        tools=[
            approval_enqueue,
            memory_write,
            zernio_follow,
            zernio_like,
            zernio_comment,
            zernio_send_dm,
        ],
        description="Enqueues or sends engagement actions: follow, like, comment, DM.",
        instructions=load_prompt("goals/f08_instagram_collab/actor"),
    )
    return Team(
        name="F08 Instagram Collab Team",
        mode="coordinate",
        model=model,
        members=[discoverer, drafter, actor],
        storage=storage,
        session_id=str(run_id),
        user_id=str(user_id),
        share_member_interactions=True,
        description="Runs one tick of the F-08 Instagram collaboration goal loop.",
        instructions=load_prompt("goals/f08_instagram_collab/leader"),
    )


# ── Stage prompt builders ─────────────────────────────────────────────────


def _build_plan_prompt(state: AgentState) -> str:
    return (
        f"User goal: Secure Instagram brand collaboration. "
        f"Niche: {state.params.get('niche', 'general')}. "
        f"Follower count: {state.params.get('follower_count', 'unknown')}. "
        f"Tick: {state.tick}. "
        "Produce an OutreachStep[] plan: follow account, like 2 recent posts, "
        "thoughtful comment, DM day 2/5/10. Return JSON array of OutreachStep objects."
    )


def _build_discover_prompt(state: AgentState) -> list[str]:
    niche = state.params.get("niche", "general")
    min_followers = state.params.get("target_min_followers", 10000)
    existing_ids = {p.prospect_id for p in state.prospects}
    return [
        (
            f"Find Instagram brand accounts in the {niche} niche with "
            f"at least {min_followers} followers that work with micro-influencers. "
            f"Exclude: {list(existing_ids)[:20]}. "
            "Return JSON: {\"prospects\": [...Prospect objects...], \"sources\": [...urls...]}."
        )
    ]


def _build_draft_warmup_prompt(state: AgentState) -> str:
    prospects_json = json.dumps([p.model_dump() for p in state.prospects[:10]])
    return (
        f"Draft warm-up actions for these Instagram brands: {prospects_json}. "
        "For each: follow the account, like their 2 most recent posts, "
        "write one authentic 2-sentence comment. "
        "Return JSON array of ActionRef objects with action_type in ['follow','like','comment']."
    )


def _build_follow_up_prompt(state: AgentState, day: int) -> str:
    sent = [a.model_dump(mode="json") for a in state.sent_actions[-10:]]
    return (
        f"Draft day-{day} Instagram DMs for these brands we've engaged with: "
        f"{json.dumps(sent)}. "
        f"Day {day} message: brief, authentic collab pitch tailored to their niche. "
        "Return JSON array of ActionRef objects with action_type='dm'. "
        "All DMs will be sent via Zernio — no deeplinks."
    )


def _build_learn_prompt(state: AgentState) -> str:
    outcomes = [a.model_dump(mode="json") for a in state.sent_actions if a.outcome]
    return (
        f"Review these Instagram engagement outcomes: {json.dumps(outcomes[:20])}. "
        "Extract 3-5 lessons about what content and targeting worked best for brand collabs. "
        "Return JSON: {\"lessons\": [{\"content\": \"...\", \"kind\": \"lesson\"}, ...]}"
    )


# ── Inngest function registration ─────────────────────────────────────────


def register_f08_functions(client: inngest.Inngest) -> list[Any]:
    """Register all F-08 Inngest functions and return them for serve()."""

    @client.create_function(
        fn_id="f08-goal-run",
        trigger=inngest.TriggerEvent(event="rova/goal.activated"),
        retries=_RETRY_CONFIG,
    )
    async def f08_run(ctx: inngest.Context, step: inngest.Step) -> dict[str, Any]:
        """Main F-08 goal loop function."""
        import traceback as _tb
        event_data = ctx.event.data
        run_id: str = event_data["run_id"]
        stage: str = event_data.get("stage", "prerequisites_check")
        attempt: int = ctx.attempt

        # Guard: only handle F-08 events
        if event_data.get("goal") != GoalType.F08_INSTAGRAM_COLLAB.value:
            return {"skipped": True, "reason": "not f08"}

        logger.info("f08_run.dispatch", run_id=run_id, stage=stage, attempt=attempt)

        try:
            # ── Step 1: Rehydrate ─────────────────────────────────────────────
            rehydrate_result = await _rehydrate_step(run_id, stage, attempt)

            if rehydrate_result.get("already_done"):
                return rehydrate_result.get("prior_result", {})

            state = AgentState.model_validate(rehydrate_result["state"])
            idem_key: str = rehydrate_result["idem_key"]

            # ── Stage dispatch ────────────────────────────────────────────────
            if stage == "prerequisites_check":
                result = await _preflight_step(run_id, state, idem_key, "f08")
                if not result["passed"]:
                    return {"halted": True, "reason": result.get("halt_reason")}
                await _emit_stage_done(run_id, "strategy_plan", event_data)

            elif stage == "strategy_plan":
                result = await _plan_step(run_id, state, idem_key)
                await _update_state_sequences(run_id, result.get("sequences", []))
                await _emit_stage_done(run_id, "discover_prospects", event_data)

            elif stage == "discover_prospects":
                queries = _build_discover_prompt(state)
                result = await _discovery_step(run_id, state, idem_key, queries)
                await _update_state_prospects(run_id, result.get("prospects", []))
                await _emit_stage_done(run_id, "draft_warmup_actions", event_data)

            elif stage == "draft_warmup_actions":
                result = await _draft_warmup_step(run_id, state, idem_key)
                await _update_state_pending_actions(run_id, result.get("actions", []))
                await _emit_stage_done(run_id, "enqueue_for_approval", event_data)

            elif stage == "enqueue_for_approval":
                await _enqueue_step(run_id, state, idem_key)
                await _set_run_status(run_id, RunStatus.WAITING_APPROVAL)
                await _emit_stage_done(run_id, "wait_for_approval", event_data)

            elif stage == "wait_for_approval":
                approval_event = await step.wait_for_event(
                    "wait_approval",
                    event="rova/approval.decided",
                    match="data.run_id",
                    timeout="72h",
                )
                if approval_event is None:
                    trust = state.params.get("trust_threshold", "manual")
                    if trust == "auto":
                        await _emit_stage_done(run_id, "execute_action", event_data)
                    else:
                        await _re_surface_approval(run_id, str(state.user_id))
                        return {"status": "approval_timeout_resurface"}
                else:
                    if approval_event["data"].get("decision") == "approved":
                        await _emit_stage_done(run_id, "execute_action", event_data)
                    else:
                        await _set_run_status(run_id, RunStatus.PAUSED)
                        return {"status": "approval_rejected"}

            elif stage == "execute_action":
                # F-08: all actions sent via Zernio — no deeplinks
                result = await _execute_step(run_id, state, idem_key, "f08")
                await _emit_stage_done(run_id, "record_outcome", event_data)

            elif stage in ("follow_up_day2", "follow_up_day5", "follow_up_day10"):
                day_map = {"follow_up_day2": 2, "follow_up_day5": 5, "follow_up_day10": 10}
                day = day_map[stage]
                next_wake = state.next_wake_at or (datetime.now(timezone.utc) + timedelta(days=1))
                await step.sleep_until("sleep_until_followup", next_wake.isoformat())
                result = await _follow_up_step(run_id, state, idem_key, day)
                next_stage = {2: "follow_up_day5", 5: "follow_up_day10", 10: "record_outcome"}[day]
                await _emit_stage_done(run_id, next_stage, event_data)

            elif stage == "record_outcome":
                await _record_outcome_step(run_id, state, idem_key)
                await _emit_stage_done(run_id, "learn", event_data)

            elif stage == "learn":
                await _learn_step(run_id, state, idem_key)
                await _emit_stage_done(run_id, "schedule_next_tick", event_data)

            elif stage == "schedule_next_tick":
                from rova_agent.workflows.goal_loop import compute_next_wake
                next_wake = compute_next_wake(state, "f08")
                await step.sleep_until("next_tick_sleep", next_wake.isoformat())
                await _increment_tick(run_id)
                await _emit_goal_tick(run_id, str(state.user_id), GoalType.F08_INSTAGRAM_COLLAB)

            elif stage == "weekly_report":
                await _weekly_report_step(run_id, state, idem_key)

            return {"run_id": run_id, "stage": stage, "status": "dispatched"}

        except Exception as _exc:
            logger.error(
                "f08_run.exception",
                run_id=run_id,
                stage=stage,
                attempt=attempt,
                error=str(_exc),
                traceback=_tb.format_exc(),
            )
            raise

    @client.create_function(
        fn_id="f08-goal-tick",
        trigger=inngest.TriggerEvent(event="rova/goal.tick"),
        retries=_RETRY_CONFIG,
    )
    async def f08_tick(ctx: inngest.Context, step: inngest.Step) -> dict[str, Any]:
        """Re-evaluate on daily tick."""
        event_data = ctx.event.data
        if event_data.get("goal") != GoalType.F08_INSTAGRAM_COLLAB.value:
            return {"skipped": True}
        run_id: str = event_data["run_id"]
        await _emit_stage_done(run_id, "prerequisites_check", {
            "run_id": run_id,
            "user_id": event_data["user_id"],
            "goal": GoalType.F08_INSTAGRAM_COLLAB.value,
        })
        return {"run_id": run_id}

    return [f08_run, f08_tick]


# ── Step body wrappers ────────────────────────────────────────────────────


async def _rehydrate_step(run_id: str, stage: str, attempt: int) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import rehydrate_session
    return await rehydrate_session(run_id, stage, attempt, "f08")


async def _preflight_step(run_id: str, state: AgentState, idem_key: str, goal_type: str) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import preflight_checks
    result = await preflight_checks(run_id, state, idem_key, goal_type)
    return result.model_dump()


async def _plan_step(run_id: str, state: AgentState, idem_key: str) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import plan_tactics
    result = await plan_tactics(run_id, state, idem_key, build_f08_team, _build_plan_prompt(state))
    return result.model_dump()


async def _discovery_step(
    run_id: str, state: AgentState, idem_key: str, queries: list[str]
) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import discovery
    result = await discovery(run_id, state, idem_key, build_f08_team, queries[0], queries)
    return result.model_dump()


async def _draft_warmup_step(run_id: str, state: AgentState, idem_key: str) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import draft_assets
    result = await draft_assets(run_id, state, idem_key, build_f08_team, _build_draft_warmup_prompt(state))
    return result.model_dump()


async def _enqueue_step(run_id: str, state: AgentState, idem_key: str) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import enqueue_for_approval
    result = await enqueue_for_approval(run_id, state, idem_key, state.pending_actions)
    return result.model_dump()


async def _execute_step(run_id: str, state: AgentState, idem_key: str, goal_type: str) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import execute_action
    result = await execute_action(run_id, state, idem_key, state.pending_actions, goal_type)
    return result.model_dump(mode="json")


async def _follow_up_step(run_id: str, state: AgentState, idem_key: str, day: int) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import draft_assets, enqueue_for_approval
    fu_idem = f"{idem_key}:followup:{day}"
    result = await draft_assets(run_id, state, fu_idem, build_f08_team, _build_follow_up_prompt(state, day))
    enqueue = await enqueue_for_approval(run_id, state, f"{fu_idem}:enqueue", result.actions)
    return {"draft": result.model_dump(), "enqueue": enqueue.model_dump()}


async def _record_outcome_step(run_id: str, state: AgentState, idem_key: str) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import record_outcome
    result = await record_outcome(run_id, state, idem_key)
    return result.model_dump()


async def _learn_step(run_id: str, state: AgentState, idem_key: str) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import learn
    result = await learn(run_id, state, idem_key, build_f08_team, _build_learn_prompt(state))
    return result.model_dump()


async def _weekly_report_step(run_id: str, state: AgentState, idem_key: str) -> dict[str, Any]:
    from rova_agent.workflows.idempotency import record_step_started, record_step_complete, write_observation
    step_id = await record_step_started(run_id, "weekly_report", idem_key)
    summary = f"Weekly report for F-08 run {run_id}, tick {state.tick}"
    await write_observation(run_id=run_id, stage="weekly_report", idem_key=idem_key, kind="outcome", content={"report": summary})
    await record_step_complete(step_id, idem_key, {"report": summary})
    return {"report": summary}


# ── State helpers (mirrors f07) ───────────────────────────────────────────


async def _load_state(run_id: str) -> AgentState:
    from rova_agent.workflows.goal_loop import load_agent_state
    return await load_agent_state(run_id)


async def _update_state_sequences(run_id: str, sequences: list[dict]) -> None:
    from rova_agent.workflows.state import OutreachStep
    state = await _load_state(run_id)
    state.sequences = [OutreachStep(**s) for s in sequences]
    from rova_agent.workflows.goal_loop import persist_agent_state
    await persist_agent_state(state)


async def _update_state_prospects(run_id: str, prospects: list[dict]) -> None:
    from rova_agent.workflows.state import Prospect
    state = await _load_state(run_id)
    existing_ids = {p.prospect_id for p in state.prospects}
    state.prospects.extend([Prospect(**p) for p in prospects if p.get("prospect_id") not in existing_ids])
    state.prospects_total = len(state.prospects)
    from rova_agent.workflows.goal_loop import persist_agent_state
    await persist_agent_state(state)


async def _update_state_pending_actions(run_id: str, actions: list[dict]) -> None:
    from rova_agent.workflows.state import ActionRef
    state = await _load_state(run_id)
    state.pending_actions = [ActionRef(**a) for a in actions]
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


async def _emit_stage_done(run_id: str, next_stage: str, event_data: dict) -> None:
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
    from rova_agent.workflows import get_inngest_client
    client = get_inngest_client()
    await client.send(
        inngest.Event(name="rova/approval.resurface", data={"run_id": run_id, "user_id": user_id}),
    )
