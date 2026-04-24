"""
Generic goal execution engine — handles ANY goal type via a single Inngest function.

Topology:
  rova/goal.activated  → rehydrate → preflight → ingest_directives
                       → plan → act → observe → learn → write_status → schedule_next

Goal routing (no code branches — expert knowledge lives in prompt templates):
  - OUTREACH goals (get_interviews, land_collabs, generate_leads, f07_*, f08_*):
      act = discover_prospects + draft_messages + enqueue_for_approval
  - CONTENT goals (grow_followers, brand_awareness, build_authority, drive_traffic,
                   increase_engagement):
      act = generate_posts + enqueue_for_approval
  - user_defined / unknown:
      act = generic content generation using the user's goal_description as the directive

Design principles:
  - Expert knowledge lives in prompt templates (rova-agent/src/rova_agent/prompts/goals/).
  - User's goal_description is the primary input — the agent determines tactics.
  - User mid-run directives are consumed from AgentState.directives at every tick.
  - status_summary is written at the end of each tick for UI visibility.
  - F-07 / F-08 events that arrive here are handled correctly — the generic engine
    delegates to the right prompt template and action type.
  - All generated content passes guardrails before entering the approval queue.
"""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID, uuid4

import inngest
import structlog

from rova_agent.workflows.state import (
    AgentState,
    ActionRef,
    ApprovalStatus,
    GoalType,
    RunStatus,
)

logger = structlog.get_logger(__name__)

_RETRY_CONFIG = 3

# ── Stage prompt builders ──────────────────────────────────────────────────


def _build_plan_prompt(state: AgentState) -> str:
    goal_desc = state.params.get("goal_description") or state.params.get("target_description", "")
    directives_text = "\n".join(f"- {d}" for d in state.directives) if state.directives else "None"
    memories_text = "\n".join(f"- {m.content}" for m in state.long_memory[:5]) if state.long_memory else "None"
    platform = state.params.get("platform") or state.params.get("platforms", [""])[0] if state.params.get("platforms") else ""
    target_value = state.params.get("target_value", "")
    metric_name = state.params.get("metric_name", "")
    target_timeframe = state.params.get("target_timeframe", "30 days")

    # Quiz answers captured during goal setup wizard — key context for planning
    quiz_answers: dict = state.params.get("quiz_answers") or {}
    if quiz_answers:
        quiz_lines = "\n".join(f"  {k}: {v}" for k, v in quiz_answers.items())
        quiz_section = f"User's onboarding quiz answers (use these to tailor every decision):\n{quiz_lines}"
    else:
        quiz_section = "User's onboarding quiz answers: (none provided)"

    return f"""
You are planning the tactics for this agent run (tick {state.tick}).

Goal type: {state.goal}
Goal description: {goal_desc}
Platform: {platform}
Target: {target_value} {metric_name} in {target_timeframe}
Budget: ${state.usd_spent:.2f} spent / ${state.params.get("budget_usd", 5.0):.2f} cap

{quiz_section}

User directives this tick:
{directives_text}

Previous learnings:
{memories_text}

For CONTENT goals: decide 3-5 post topics to generate this tick.
For OUTREACH goals: decide search queries to find prospects and message types to draft.
For USER_DEFINED goals: interpret the goal description and choose the most impactful actions.

Tools you may emit instead of actions this tick:
  - ask_user(question_text, options?) — If a genuine ambiguity blocks progress
    (e.g. missing target audience, tone preference, unclear goal scope), emit
    an ask_user instruction to pause the run and request clarification via the
    Action Center. Be terse (≤ 500 chars), offer ≤ 4 options, and ONLY ask
    when a wrong guess would waste the user's budget. Otherwise proceed.

Return JSON: {{
  "action_type": "content_posts" | "outreach" | "mixed" | "ask_user",
  "topics": ["topic1", "topic2", ...],
  "search_queries": ["query1", ...],
  "message_types": ["connect", "dm", "comment"],
  "ask_user": {{
    "question_text": "...",
    "reasoning": "why this clarification unblocks progress",
    "options": [{{"value": "a", "label": "..."}}, ...]
  }},
  "plan_summary": "one sentence"
}}
"""


def _build_content_act_prompt(state: AgentState, topics: list[str]) -> str:
    goal_desc = state.params.get("goal_description") or state.params.get("target_description", "")
    platform = state.params.get("platform") or ""
    brand_voice = state.params.get("brand_voice", "")
    directives_text = "\n".join(f"- {d}" for d in state.directives) if state.directives else "None"
    quiz_answers: dict = state.params.get("quiz_answers") or {}
    quiz_context = (
        "User context from onboarding: " + "; ".join(f"{k}={v}" for k, v in quiz_answers.items())
        if quiz_answers else ""
    )

    needs_visuals = str(quiz_answers.get("needs_visuals") or "none").lower()

    # Visual-attachment guidance — LLM drives the decision, no Python branches
    # (per PRINCIPLES §5, brief T-W5-03b §4). The prompt cites the exact
    # needs_visuals value from the user's onboarding quiz so the model can
    # route to generate_media_asset or skip it.
    visual_instruction = (
        "\nVisual attachments (quiz_answers.needs_visuals = "
        f"'{needs_visuals}'):\n"
    )
    if needs_visuals == "none" or not needs_visuals:
        visual_instruction += (
            "  The user opted out of visuals. Do NOT call generate_media_asset. "
            "Post text-only.\n"
        )
    elif needs_visuals == "gif":
        visual_instruction += (
            "  The user asked for GIFs. GIF generation is deferred to Wave 6 "
            "(see ADR-011). Do NOT call generate_media_asset. Post text-only "
            "and note in the draft's reasoning: 'GIF skipped (Wave 6 deferral)'.\n"
        )
    elif needs_visuals in ("image", "video", "mixed"):
        if needs_visuals == "mixed":
            visual_instruction += (
                "  The user asked for a mix — alternate image/video across the "
                "posts you generate this tick. Start with image for the first "
                "post, video for the second, then repeat.\n"
            )
        elif needs_visuals == "image":
            visual_instruction += "  The user asked for images on every post.\n"
        else:
            visual_instruction += "  The user asked for short videos on every post.\n"
        visual_instruction += (
            "  For each post, BEFORE queue_for_approval, call:\n"
            "    generate_media_asset(\n"
            "      user_id=(current user),\n"
            "      run_id=(current run),\n"
            "      kind=('image'|'video'),\n"
            "      prompt=(a 1-2 sentence visual description derived from the post),\n"
            "      aspect_ratio=('1:1' for image, '9:16' for video reels),\n"
            "      duration_s=5  # video only; 3-10s range\n"
            "    )\n"
            "  The tool returns one of:\n"
            "    {status:'ready', asset_id, signed_url, kind, cost_usd} — attach\n"
            "      the {asset_id, kind, signed_url} to the approval row's\n"
            "      action_payload.media field so Zernio picks it up on publish.\n"
            "    {status:'quota_exceeded'} — fall back: post text-only for\n"
            "      that post and add 'Media skipped (daily cap)' to reasoning.\n"
            "    {status:'tier_upgrade_required'} — (video only, Launch tier)\n"
            "      retry with kind='image' instead. If that also fails, post\n"
            "      text-only.\n"
            "    {status:'failed'} — post text-only and note the error in\n"
            "      reasoning.\n"
        )

    return f"""
Generate {len(topics)} social media posts for these topics: {json.dumps(topics)}

Platform: {platform}
Goal: {goal_desc}
Brand voice: {brand_voice or "professional yet approachable"}
{quiz_context}
User directives: {directives_text}
{visual_instruction}
For each topic, use the generate_post tool with:
  user_id = (current user)
  topic = (the topic)
  platform = {platform}
  goal_description = "{goal_desc}"
  brand_voice = "{brand_voice}"

After generating all posts, use queue_for_approval for each one.
Attach any generated media asset via action_payload.media = {{
  asset_id: uuid,
  kind: 'image'|'video',
  signed_url: url
}} on the approval row.
Return JSON: {{"posts_generated": N, "queue_ids": [...], "media_asset_ids": [...]}}
"""


def _build_outreach_act_prompt(state: AgentState, queries: list[str], message_types: list[str]) -> str:
    goal_desc = state.params.get("goal_description") or state.params.get("target_description", "")
    platform = state.params.get("platform") or ""
    directives_text = "\n".join(f"- {d}" for d in state.directives) if state.directives else "None"

    return f"""
Find prospects and draft outreach for this goal.

Platform: {platform}
Goal: {goal_desc}
Search queries: {json.dumps(queries)}
Message types to draft: {message_types}
User directives: {directives_text}

Steps:
1. Use search_recruiters (or equivalent search tool) for each query.
2. For each prospect found, draft the appropriate message using draft_connection_note / draft_dm_sequence.
3. Queue each draft via queue_for_approval.

Return JSON: {{"prospects_found": N, "drafts_created": N, "queue_ids": [...]}}
"""


def _build_learn_prompt(state: AgentState) -> str:
    outcomes = [a.model_dump(mode="json") for a in state.sent_actions[-10:] if a.outcome]
    generated = state.generated_posts[-5:] if state.generated_posts else []
    directives_text = "\n".join(f"- {d}" for d in state.directives) if state.directives else "None"

    return f"""
Review this tick's outcomes and extract lessons.

Goal: {state.goal}
Outcomes: {json.dumps(outcomes)}
Generated posts: {json.dumps(generated)}
User directives applied: {directives_text}
Tick: {state.tick}

Extract 2-4 concrete lessons about what worked and what to change next tick.
Return JSON: {{"lessons": [{{"content": "...", "kind": "lesson"}}]}}
"""


def _build_status_summary(
    state: AgentState,
    plan_result: dict,
    act_result: dict,
    learn_result: dict,
) -> str:
    action_type = plan_result.get("action_type", "unknown")
    plan_summary = plan_result.get("plan_summary", "")

    if action_type == "content_posts":
        posts_count = act_result.get("posts_generated", 0)
        queue_count = len(act_result.get("queue_ids", []))
        action_desc = f"Generated {posts_count} post(s); {queue_count} queued for approval."
    elif action_type == "outreach":
        prospects = act_result.get("prospects_found", 0)
        drafts = act_result.get("drafts_created", 0)
        action_desc = f"Found {prospects} prospect(s); drafted {drafts} message(s) for approval."
    else:
        action_desc = f"Completed mixed actions this tick."

    lessons_count = len(learn_result.get("memory_ids", []))
    directives_note = f" Applied {len(state.directives)} user directive(s)." if state.directives else ""
    cost_note = f" Cost this run: ${state.usd_spent:.2f}."

    return (
        f"Tick {state.tick} complete. Plan: {plan_summary} "
        f"{action_desc} Wrote {lessons_count} lesson(s) to memory.{directives_note}{cost_note}"
    )


# ── Inngest function registration ──────────────────────────────────────────


def register_generic_functions(client: inngest.Inngest) -> list[Any]:
    """Register the generic goal loop function. Returns list for serve()."""

    @client.create_function(
        fn_id="generic-goal-run",
        trigger=inngest.TriggerEvent(event="rova/goal.activated"),
        retries=_RETRY_CONFIG,
    )
    async def generic_goal_run(ctx: inngest.Context, step: inngest.Step) -> dict[str, Any]:
        """
        Generic goal loop handler.

        Guards: skips events that belong to F-07 or F-08 (they are handled
        by their dedicated functions). For all other goal types — including
        future goals and user_defined — this function owns the full loop.
        """
        event_data = ctx.event.data
        goal_value: str = str(event_data.get("goal", ""))
        run_id: str = event_data["run_id"]
        stage: str = event_data.get("stage", "prerequisites_check")
        attempt: int = ctx.attempt

        # F-07 and F-08 have dedicated handlers — let them own it
        if goal_value in (GoalType.F07_LINKEDIN_INTERVIEW.value, GoalType.F08_INSTAGRAM_COLLAB.value):
            return {"skipped": True, "reason": "delegated_to_dedicated_handler"}

        logger.info(
            "generic_goal.dispatch",
            run_id=run_id,
            goal=goal_value,
            stage=stage,
            attempt=attempt,
        )

        try:
            return await _generic_run_inner(ctx, step, event_data, run_id, goal_value, stage, attempt)
        except Exception as exc:
            import traceback as _tb

            logger.error(
                "generic_goal.exception",
                run_id=run_id,
                goal=goal_value,
                stage=stage,
                error=str(exc),
                traceback=_tb.format_exc(),
            )
            raise

    @client.create_function(
        fn_id="generic-goal-tick",
        trigger=inngest.TriggerEvent(event="rova/goal.tick"),
        retries=_RETRY_CONFIG,
    )
    async def generic_goal_tick(ctx: inngest.Context, step: inngest.Step) -> dict[str, Any]:
        """Re-evaluate plan vs progress on daily tick (generic goals only)."""
        event_data = ctx.event.data
        goal_value: str = str(event_data.get("goal", ""))

        if goal_value in (GoalType.F07_LINKEDIN_INTERVIEW.value, GoalType.F08_INSTAGRAM_COLLAB.value):
            return {"skipped": True}

        run_id: str = event_data["run_id"]
        await _emit_stage(run_id, "prerequisites_check", {
            "run_id": run_id,
            "user_id": event_data["user_id"],
            "goal": goal_value,
        })
        return {"run_id": run_id, "tick": event_data.get("tick", 0)}

    return [generic_goal_run, generic_goal_tick]


# ── Inner loop ─────────────────────────────────────────────────────────────


async def _generic_run_inner(
    ctx: inngest.Context,
    step: inngest.Step,
    event_data: dict,
    run_id: str,
    goal_value: str,
    stage: str,
    attempt: int,
) -> dict[str, Any]:
    from rova_agent.workflows.goal_loop import (
        rehydrate_session,
        preflight_checks,
        enqueue_for_approval,
        record_outcome,
        compute_next_wake,
        persist_agent_state,
        load_agent_state,
    )

    # ── Step 1: Rehydrate ─────────────────────────────────────────────────
    rehydrate_result = await rehydrate_session(run_id, stage, attempt, goal_value)
    if rehydrate_result.get("already_done"):
        return rehydrate_result.get("prior_result", {})

    state = AgentState.model_validate(rehydrate_result["state"])
    idem_key: str = rehydrate_result["idem_key"]

    # ── Stage dispatch ────────────────────────────────────────────────────
    if stage == "prerequisites_check":
        # Generalised preflight: platform = first connected platform or from params
        platform = state.params.get("platform") or "linkedin"
        result = await _generic_preflight(run_id, state, idem_key, goal_value)
        if not result["passed"]:
            return {"halted": True, "reason": result.get("halt_reason")}
        await _emit_stage(run_id, "ingest_directives", event_data)

    elif stage == "ingest_directives":
        # Pull any pending directives from the DB into state
        await _ingest_directives(run_id, state)
        await persist_agent_state(state)
        await _emit_stage(run_id, "plan", event_data)

    elif stage == "plan":
        plan_result = await _plan_step(run_id, state, idem_key, goal_value)
        # Store plan in state.params for the act step
        state.params["_current_plan"] = plan_result
        await persist_agent_state(state)
        await _emit_stage(run_id, "act", event_data)

    elif stage == "act":
        plan_result = state.params.get("_current_plan", {})
        # Planner chose to ask a clarifying question instead of acting this tick
        if plan_result.get("action_type") == "ask_user":
            question_id = await _ask_user_step(run_id, state, idem_key, plan_result)
            state.params["_pending_question_id"] = question_id
            await persist_agent_state(state)
            await _set_run_status(run_id, state, RunStatus.WAITING_APPROVAL)
            await _emit_stage(run_id, "wait_for_question", event_data)
        else:
            act_result = await _act_step(run_id, state, idem_key, goal_value, plan_result)
            state.params["_current_act"] = act_result
            await persist_agent_state(state)
            await _emit_stage(run_id, "enqueue_for_approval", event_data)

    elif stage == "wait_for_question":
        question_id = state.params.get("_pending_question_id")
        if not question_id:
            # Misconfigured transition — resume plan rather than hanging.
            await _emit_stage(run_id, "plan", event_data)
            return {"status": "wait_for_question_no_id"}
        resume_event = await step.wait_for_event(
            "wait_question_answered",
            event="rova/question.answered",
            match="data.question_id",
            timeout="24h",
            if_=f"event.data.question_id == '{question_id}'",
        )
        if resume_event is None:
            # TTL timeout — mark expired and continue with best guess
            from rova_agent.tools.questions import mark_question_expired
            await mark_question_expired(question_id)
            # Stash the fact so the next plan tick knows to fall back
            state.directives.append(
                f"(Clarification timed out — proceeding with best-guess on question {question_id})"
            )
            state.params.pop("_pending_question_id", None)
            await persist_agent_state(state)
            await _emit_stage(run_id, "plan", event_data)
            return {"status": "question_expired"}
        # Pull the answer into directives so the planner sees it next tick
        data = resume_event["data"] if isinstance(resume_event, dict) else resume_event.data
        answer_value = data.get("answer_value") or ""
        answer_note = data.get("answer_note") or ""
        ans_summary = answer_value + (f" ({answer_note})" if answer_note else "")
        state.directives.append(f"User answered clarification: {ans_summary}")
        state.params.pop("_pending_question_id", None)
        await persist_agent_state(state)
        await _emit_stage(run_id, "plan", event_data)
        return {"status": "question_answered", "question_id": question_id}

    elif stage == "enqueue_for_approval":
        # Enqueue any pending_actions assembled during act
        if state.pending_actions:
            enqueue_result = await enqueue_for_approval(run_id, state, idem_key, state.pending_actions)
            # Merge queue_ids back so status_summary can report them
            act_result = state.params.get("_current_act", {})
            existing_ids = act_result.get("queue_ids", [])
            act_result["queue_ids"] = existing_ids + enqueue_result.queue_ids
            state.params["_current_act"] = act_result
            await persist_agent_state(state)
        # Transition: if any items enqueued, wait_for_approval; otherwise go to learn
        if state.pending_actions:
            await _set_run_status(run_id, state, RunStatus.WAITING_APPROVAL)
            await _emit_stage(run_id, "wait_for_approval", event_data)
        else:
            await _emit_stage(run_id, "learn", event_data)

    elif stage == "wait_for_approval":
        trust = state.params.get("trust_threshold", "manual")
        if trust == "auto":
            await _emit_stage(run_id, "execute_action", event_data)
        else:
            approval_event = await step.wait_for_event(
                "wait_approval_generic",
                event="rova/approval.decided",
                match="data.run_id",
                timeout="72h",
            )
            if approval_event is None:
                # Timeout — resurface
                await _re_surface_approval(run_id, str(state.user_id))
                return {"status": "approval_timeout_resurface"}
            decision = approval_event["data"].get("decision")
            if decision == "approved":
                await _emit_stage(run_id, "execute_action", event_data)
            else:
                await _set_run_status(run_id, state, RunStatus.PAUSED)
                return {"status": "approval_rejected"}

    elif stage == "execute_action":
        await _execute_step(run_id, state, idem_key, goal_value)
        await _emit_stage(run_id, "learn", event_data)

    elif stage == "learn":
        learn_result = await _learn_step(run_id, state, idem_key, goal_value)
        plan_result = state.params.get("_current_plan", {})
        act_result = state.params.get("_current_act", {})
        summary = _build_status_summary(state, plan_result, act_result, learn_result)
        state.status_summary = summary
        state.directives = []  # clear consumed directives
        await persist_agent_state(state)
        await _emit_stage(run_id, "schedule_next_tick", event_data)

    elif stage == "schedule_next_tick":
        next_wake = compute_next_wake(state, goal_value)
        state.next_wake_at = next_wake
        state.tick += 1
        await persist_agent_state(state)
        # next_wake may be datetime or string — Inngest needs datetime
        if isinstance(next_wake, str):
            from datetime import datetime as _dt
            next_wake_dt = _dt.fromisoformat(next_wake.replace("Z", "+00:00"))
        else:
            next_wake_dt = next_wake
        await step.sleep_until("generic_next_tick_sleep", next_wake_dt)
        await _emit_goal_tick(run_id, str(state.user_id), goal_value)

    return {"run_id": run_id, "stage": stage, "goal": goal_value, "status": "dispatched"}


# ── Step implementations ───────────────────────────────────────────────────


async def _generic_preflight(
    run_id: str,
    state: AgentState,
    idem_key: str,
    goal_value: str,
) -> dict:
    """
    Generalised preflight check that works for any goal type.
    Detects the platform from state.params and verifies account connectivity.
    """
    from rova_agent.workflows.state import PreflightOutput
    from rova_agent.workflows.idempotency import (
        record_step_started,
        record_step_complete,
        write_observation,
    )
    from rova_agent.settings import get_settings
    from rova_agent.db import get_pool

    settings = get_settings()
    step_id = await record_step_started(run_id, "preflight_checks", idem_key)

    checks: dict[str, bool] = {}
    halt_reason: str | None = None

    # Determine platform(s) from state
    platforms_param = state.params.get("platforms") or []
    platform_param = state.params.get("platform") or ""
    platforms_to_check = platforms_param if platforms_param else ([platform_param] if platform_param else [])

    pool = await get_pool()

    if platforms_to_check:
        async with pool.acquire() as conn:
            rows = await conn.fetch(
                "SELECT platform FROM social_accounts WHERE user_id = $1 AND platform = ANY($2)",
                str(state.user_id),
                platforms_to_check,
            )
        connected = {r["platform"] for r in rows}
        account_connected = bool(connected)
        checks["account_connected"] = account_connected
        if not account_connected:
            platforms_str = ", ".join(platforms_to_check)
            halt_reason = f"No account connected for platform(s): {platforms_str}. Connect an account to continue."
    else:
        # No platform specified — warn but don't block (user_defined goals may not need one)
        checks["account_connected"] = True

    # Cost budget
    within_budget = state.usd_spent < settings.RUN_COST_CAP_USD
    checks["within_cost_budget"] = within_budget
    if not within_budget and halt_reason is None:
        halt_reason = (
            f"Cost cap reached (${state.usd_spent:.2f} / ${settings.RUN_COST_CAP_USD:.2f}). "
            "Upgrade your plan or wait for daily reset."
        )

    # Time cap (90 days for all generic goals)
    if state.run_started_at:
        days_elapsed = (datetime.now(timezone.utc) - state.run_started_at).days
        checks["within_time_cap"] = days_elapsed < 90
        if not checks["within_time_cap"] and halt_reason is None:
            halt_reason = "Run reached 90-day hard cap. Completing with learn + report."
    else:
        checks["within_time_cap"] = True

    passed = all(checks.values())
    output = PreflightOutput(passed=passed, checks=checks, halt_reason=halt_reason)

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
        from rova_agent.workflows.goal_loop import _emit_halt_event
        await _emit_halt_event(run_id, halt_reason, state)

    return output.model_dump()


async def _ingest_directives(run_id: str, state: AgentState) -> None:
    """
    Load pending user directives from the goals.directives_pending column
    into state.directives, then clear the column.
    """
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        # Try to read directives_pending; column added by migration 019
        try:
            row = await conn.fetchrow(
                """
                SELECT directives_pending FROM goals
                WHERE user_id = $1
                  AND status = 'active'
                ORDER BY created_at DESC
                LIMIT 1
                """,
                str(state.user_id),
            )
            if row and row["directives_pending"]:
                pending: list[str] = row["directives_pending"]
                state.directives.extend(d for d in pending if d not in state.directives)
                # Clear after reading so they're not reprocessed next tick
                await conn.execute(
                    "UPDATE goals SET directives_pending = '{}' WHERE user_id = $1 AND status = 'active'",
                    str(state.user_id),
                )
        except Exception as exc:
            # Column may not exist pre-migration — safe to ignore
            logger.debug("ingest_directives.skipped", reason=str(exc))


async def _plan_step(
    run_id: str,
    state: AgentState,
    idem_key: str,
    goal_value: str,
) -> dict:
    """Call Gemini directly to produce a plan for this tick."""
    from rova_agent.workflows.idempotency import (
        record_step_started,
        record_step_complete,
        write_observation,
    )
    from rova_agent.tools.generate_post import _call_gemini_post, _parse_json

    step_id = await record_step_started(run_id, "plan_tactics", idem_key)

    prompt = _build_plan_prompt(state)
    system = (
        "You are a senior social media strategist. "
        "Analyse the goal and current state, then produce a concrete action plan for this tick. "
        "Respond ONLY with a JSON plan object."
    )

    try:
        raw, _, _ = await _call_gemini_post(
            system=system,
            prompt=prompt,
            user_id=str(state.user_id),
            run_id=run_id,
        )
        plan = _parse_json(raw)
    except Exception as exc:
        logger.warning("plan_step.parse_failed", error=str(exc))
        # Universal fallback plan — LLM drives action type selection
        plan = {
            "action_type": "content_posts",
            "topics": [state.params.get("goal_description") or state.params.get("target_description") or "engaging content"],
            "search_queries": [],
            "message_types": [],
            "plan_summary": "Generate content posts aligned with the goal.",
        }

    await write_observation(
        run_id=run_id,
        stage="plan_tactics",
        idem_key=idem_key,
        kind="thought",
        content={"plan_summary": plan.get("plan_summary", "")},
        output_json=plan,
    )
    await record_step_complete(step_id, idem_key, plan)
    return plan


async def _act_step(
    run_id: str,
    state: AgentState,
    idem_key: str,
    goal_value: str,
    plan: dict,
) -> dict:
    """
    Execute the plan's actions.

    Content goals → call generate_post for each topic → add to state.pending_actions.
    Outreach goals → search + draft (delegates to goal_loop helpers for now).
    """
    from rova_agent.workflows.idempotency import (
        record_step_started,
        record_step_complete,
        write_observation,
    )

    step_id = await record_step_started(run_id, "act", idem_key)

    action_type = plan.get("action_type", "content_posts")
    result: dict = {"queue_ids": [], "posts_generated": 0, "prospects_found": 0, "drafts_created": 0}

    if action_type in ("content_posts", "mixed"):
        topics = plan.get("topics", [])
        if not topics:
            # Derive a topic from goal description
            topics = [state.params.get("goal_description") or state.params.get("target_description") or "engaging content"]

        platform = state.params.get("platform") or state.params.get("platforms", ["instagram"])[0]
        brand_voice = state.params.get("brand_voice", "")
        goal_desc = state.params.get("goal_description") or state.params.get("target_description", "")

        from rova_agent.tools.generate_post import generate_post_direct as generate_post

        posts_generated = 0
        for topic in topics[:5]:  # cap at 5 posts per tick
            try:
                post = await generate_post(
                    user_id=str(state.user_id),
                    topic=topic,
                    platform=platform,
                    goal_description=goal_desc,
                    brand_voice=brand_voice,
                    run_id=run_id,
                )
                # Store as a pending action for approval
                action = ActionRef(
                    action_id=str(uuid4()),
                    prospect_id="",
                    action_type="post_publish",
                    content=post["content"],
                    predicted_impact=0.5,
                    approval_status=ApprovalStatus.PENDING,
                    queue_item_id=None,
                )
                state.pending_actions.append(action)
                state.generated_posts.append(post)
                posts_generated += 1
            except Exception as exc:
                logger.warning("act_step.generate_post_failed", topic=topic, error=str(exc))

        result["posts_generated"] = posts_generated

    if action_type in ("outreach", "mixed"):
        # For outreach goals in the generic engine, build a minimal set of
        # pending_actions from the search queries in the plan.
        # Full outreach is handled by the dedicated F-07/F-08 handlers.
        queries = plan.get("search_queries", [])
        result["prospects_found"] = 0
        result["drafts_created"] = 0

        if queries:
            # We don't have the full Agno team here — log a thought and
            # note that outreach goals should use the dedicated handler.
            await write_observation(
                run_id=run_id,
                stage="act",
                idem_key=f"{idem_key}:outreach_note",
                kind="thought",
                content={
                    "note": (
                        "Outreach goal handled via generic engine. "
                        "For full LinkedIn/Instagram outreach, the goal should activate F-07/F-08. "
                        f"Queries planned: {queries}"
                    )
                },
            )

    await write_observation(
        run_id=run_id,
        stage="act",
        idem_key=idem_key,
        kind="action",
        content={
            "action_type": action_type,
            "posts_generated": result["posts_generated"],
            "prospects_found": result["prospects_found"],
        },
        output_json=result,
    )
    await record_step_complete(step_id, idem_key, result)
    return result


async def _ask_user_step(
    run_id: str,
    state: AgentState,
    idem_key: str,
    plan: dict,
) -> str:
    """Invoke the ask_user tool based on the planner's ask_user plan entry.

    Returns the question_id for the workflow to wait on.
    """
    from rova_agent.tools.questions import ask_user
    from rova_agent.tools.common import set_run_context
    from rova_agent.workflows.idempotency import (
        record_step_started,
        record_step_complete,
        write_observation,
    )

    step_id = await record_step_started(run_id, "ask_user", idem_key)

    ask_spec: dict = plan.get("ask_user") or {}
    question_text = str(ask_spec.get("question_text", ""))[:500].strip()
    reasoning = ask_spec.get("reasoning")
    options = ask_spec.get("options") or None
    # Sanitise options shape if given as list of strings
    if isinstance(options, list) and options and isinstance(options[0], str):
        options = [{"value": o, "label": o} for o in options]

    set_run_context(run_id=run_id, user_id=str(state.user_id))
    result = await ask_user(
        run_id=run_id,
        user_id=str(state.user_id),
        tick=state.tick,
        node_id="planner.ask_user",
        question_text=question_text or "Agent needs more information to proceed.",
        reasoning=reasoning,
        options=options,
        ttl_hours=24,
        context={"plan": plan},
    )

    await write_observation(
        run_id=run_id,
        stage="ask_user",
        idem_key=idem_key,
        kind="action",
        content={"question_text": question_text, "has_options": bool(options)},
        output_json=result,
    )
    await record_step_complete(step_id, idem_key, result)
    return result["question_id"]


async def _execute_step(
    run_id: str,
    state: AgentState,
    idem_key: str,
    goal_value: str,
) -> dict:
    """
    Execute approved actions via the adapter registry.

    For content goals: approved posts are published via Zernio.
    For outreach goals: delegates to the adapter registry (F-07/F-08 adapters).
    """
    from rova_agent.workflows.goal_loop import execute_action

    # Filter to approved actions
    approved = [a for a in state.pending_actions if a.approval_status == ApprovalStatus.APPROVED]
    if not approved:
        logger.info("execute_step.no_approved_actions", run_id=run_id)
        return {"sent": 0}

    result = await execute_action(run_id, state, idem_key, approved, goal_value)
    state.sent_actions.extend(result.sent_actions)
    state.pending_actions = [
        a for a in state.pending_actions if a.approval_status != ApprovalStatus.APPROVED
    ]
    from rova_agent.workflows.goal_loop import persist_agent_state
    await persist_agent_state(state)
    return result.model_dump(mode="json")


async def _learn_step(
    run_id: str,
    state: AgentState,
    idem_key: str,
    goal_value: str,
) -> dict:
    """Reflect on this tick's outcomes and write lessons to long-term memory."""
    from rova_agent.workflows.idempotency import (
        record_step_started,
        record_step_complete,
        write_observation,
    )
    from rova_agent.tools.generate_post import _call_gemini_post, _parse_json

    step_id = await record_step_started(run_id, "learn", idem_key)

    prompt = _build_learn_prompt(state)
    system = (
        "You are reflecting on a completed agent tick to extract learning for the next one. "
        "Respond ONLY with a JSON lessons object."
    )

    try:
        raw, _, _ = await _call_gemini_post(
            system=system,
            prompt=prompt,
            user_id=str(state.user_id),
            run_id=run_id,
        )
        parsed = _parse_json(raw)
        lessons = parsed.get("lessons", [])
    except Exception as exc:
        logger.warning("learn_step.parse_failed", error=str(exc))
        lessons = [{"content": f"Tick {state.tick} completed for goal {goal_value}.", "kind": "lesson"}]

    memory_ids: list[str] = []
    try:
        from rova_agent.memory import write_outcome_memory

        for lesson in lessons:
            mem_id = await write_outcome_memory(
                user_id=str(state.user_id),
                run_id=run_id,
                kind="lesson",
                content=lesson.get("content", str(lesson)),
            )
            memory_ids.append(str(mem_id))
    except ImportError:
        logger.debug("learn_step.memory_module_unavailable")

    output = {"lessons_written": len(lessons), "memory_ids": memory_ids}

    await write_observation(
        run_id=run_id,
        stage="learn",
        idem_key=idem_key,
        kind="outcome",
        content={"lessons_count": len(lessons)},
        output_json=output,
    )
    await record_step_complete(step_id, idem_key, output)
    return output


# ── State helpers ──────────────────────────────────────────────────────────


async def _set_run_status(run_id: str, state: AgentState, status: RunStatus) -> None:
    state.status = status
    from rova_agent.workflows.goal_loop import persist_agent_state
    await persist_agent_state(state)


# ── Event emission helpers ─────────────────────────────────────────────────


async def _emit_stage(run_id: str, next_stage: str, event_data: dict) -> None:
    from rova_agent.workflows import get_inngest_client

    client = get_inngest_client()
    await client.send(
        inngest.Event(
            name="rova/goal.activated",
            id=f"{run_id}:{next_stage}:generic",
            data={**event_data, "stage": next_stage},
        )
    )


async def _emit_goal_tick(run_id: str, user_id: str, goal_value: str) -> None:
    from rova_agent.workflows import get_inngest_client

    client = get_inngest_client()
    await client.send(
        inngest.Event(
            name="rova/goal.tick",
            id=f"{run_id}:generic:tick:next",
            data={"run_id": run_id, "user_id": user_id, "goal": goal_value},
        )
    )


async def _re_surface_approval(run_id: str, user_id: str) -> None:
    from rova_agent.workflows import get_inngest_client

    client = get_inngest_client()
    await client.send(
        inngest.Event(
            name="rova/approval.resurface",
            data={"run_id": run_id, "user_id": user_id},
        )
    )


# ── HTTP-dispatched tick entry point ───────────────────────────────────────


async def run_generic_tick(run_id: str) -> dict:
    """
    Direct (non-Inngest) execution of one full tick for any goal type.
    Called by POST /runs via _run_tick_safe(). Runs the full:
      preflight → ingest_directives → plan → act → enqueue → learn → schedule_next
    cycle without requiring an Inngest ctx/step context.

    This is the key entry point for the HTTP-dispatched path.
    """
    from rova_agent.workflows.goal_loop import (
        load_agent_state,
        enqueue_for_approval,
        compute_next_wake,
        persist_agent_state,
    )
    from rova_agent.workflows.idempotency import make_correlation_id
    from rova_agent.db import get_pool

    try:
        # ── Load state ────────────────────────────────────────────────────
        state = await load_agent_state(run_id)
        goal_value: str = state.goal
        idem_key: str = make_correlation_id(run_id, "direct_tick", state.tick)

        # ── Preflight ─────────────────────────────────────────────────────
        preflight = await _generic_preflight(run_id, state, idem_key, goal_value)
        if not preflight["passed"]:
            return {"run_id": run_id, "halted": True, "reason": preflight.get("halt_reason")}

        # ── Ingest directives ─────────────────────────────────────────────
        await _ingest_directives(run_id, state)

        # ── Plan ──────────────────────────────────────────────────────────
        plan_result = await _plan_step(run_id, state, idem_key, goal_value)
        state.params["_current_plan"] = plan_result

        # ── Act ───────────────────────────────────────────────────────────
        act_result = await _act_step(run_id, state, idem_key, goal_value, plan_result)
        state.params["_current_act"] = act_result

        # ── Enqueue pending actions for approval ──────────────────────────
        if state.pending_actions:
            enqueue_result = await enqueue_for_approval(run_id, state, idem_key, state.pending_actions)
            existing_ids = act_result.get("queue_ids", [])
            act_result["queue_ids"] = existing_ids + enqueue_result.queue_ids
            state.pending_actions = []

        # Persist after enqueue so queue_ids are recorded
        await persist_agent_state(state)

        # ── Learn ─────────────────────────────────────────────────────────
        learn_result = await _learn_step(run_id, state, idem_key, goal_value)

        # ── Build status summary ──────────────────────────────────────────
        summary = _build_status_summary(state, plan_result, act_result, learn_result)
        state.status_summary = summary
        state.directives = []
        state.tick += 1

        # ── Schedule next wake ────────────────────────────────────────────
        next_wake = compute_next_wake(state, goal_value)
        state.next_wake_at = next_wake

        # ── Final persist ─────────────────────────────────────────────────
        await persist_agent_state(state)

        return {
            "run_id": run_id,
            "tick": state.tick,
            "status": "complete",
            "goal": goal_value,
            "summary": summary,
        }

    except Exception as exc:
        import traceback as _tb

        logger.error(
            "run_generic_tick.exception",
            run_id=run_id,
            error=str(exc),
            traceback=_tb.format_exc(),
        )
        # Mark the run as errored in the DB
        try:
            from rova_agent.db import get_pool as _get_pool
            pool = await _get_pool()
            async with pool.acquire() as conn:
                await conn.execute(
                    "UPDATE agent_runs SET status = 'error' WHERE id = $1",
                    run_id,
                )
        except Exception as db_exc:
            logger.error("run_generic_tick.status_update_failed", run_id=run_id, error=str(db_exc))
        raise
