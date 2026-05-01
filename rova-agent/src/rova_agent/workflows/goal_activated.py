"""
Inngest function for `rova/goal.activated` (Wave E1).

When `POST /api/goals/start` succeeds it emits `rova/goal.activated`. This
function picks the event up, builds the real LangGraph (planner → researcher
→ executor → observer → critic → hitl_composer → learner), and drives it to
the first interrupt point (typically `awaiting_human` after a card is composed).

The graph is checkpointed in Postgres so subsequent `card.confirmed` events
resume the same thread.
"""
from __future__ import annotations

from typing import Any

import inngest
import structlog

logger = structlog.get_logger(__name__)


def register_goal_activated_functions(client: inngest.Inngest) -> list[Any]:
    @client.create_function(
        fn_id="goal-activated",
        trigger=inngest.TriggerEvent(event="rova/goal.activated"),
        retries=2,
    )
    async def goal_activated_handler(ctx: inngest.Context, step: inngest.Step) -> dict:
        data = ctx.event.data or {}
        run_id: str = data.get("run_id", "")
        user_id: str = data.get("user_id", "")
        goal: str = data.get("goal", "")
        params: dict = data.get("params") or {}

        if not run_id or not user_id:
            raise ValueError("rova/goal.activated missing run_id or user_id")

        logger.info("goal_activated.starting", run_id=run_id, user_id=user_id)

        result = await step.run(
            "drive-real-graph",
            lambda: _drive_real_graph(
                run_id=run_id, user_id=user_id, goal=goal, params=params,
            ),
        )

        logger.info("goal_activated.tick_done", run_id=run_id, status=result.get("status"))
        return {"run_id": run_id, **result}

    @client.create_function(
        fn_id="card-confirmed",
        trigger=inngest.TriggerEvent(event="rova/run.card_confirmed"),
        retries=1,
    )
    async def card_confirmed_handler(ctx: inngest.Context, step: inngest.Step) -> dict:
        data = ctx.event.data or {}
        run_id: str = data.get("run_id", "")
        action: str = data.get("action", "i_did_it")
        if not run_id:
            raise ValueError("rova/run.card_confirmed missing run_id")
        logger.info("card_confirmed.resuming", run_id=run_id, action=action)
        result = await step.run(
            "resume-graph-after-card",
            lambda: _resume_after_card(run_id=run_id, action=action),
        )
        return {"run_id": run_id, **result}

    return [goal_activated_handler, card_confirmed_handler]


async def _drive_real_graph(
    *, run_id: str, user_id: str, goal: str, params: dict,
) -> dict:
    """Build the real graph and ainvoke it to first interrupt or completion.

    Goal-kind classification + required_values come from the intake route via
    `params`. We pass them into the initial GoalState so the planner doesn't
    have to re-ask.
    """
    from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
    from rova_agent.agents.graph import build_real_graph
    from rova_agent.agents.state import make_initial_state
    from rova_agent.db import get_pool
    from rova_agent.settings import get_settings

    # Pause guard (W1-T4): if the operator paused this run before the handler
    # picked the event up, do not drive the graph. The heartbeat cron skips
    # paused rows; resume is via rova/run.resume.requested.
    pool = await get_pool()
    async with pool.acquire() as conn:
        existing_status = await conn.fetchval(
            "SELECT status::text FROM public.agent_runs "
            "WHERE id = $1::uuid",
            run_id,
        )
    if existing_status == "paused":
        logger.info(
            "goal_activated.skipped_paused", run_id=run_id, user_id=user_id,
        )
        return {"status": "paused", "skipped": True}

    settings = get_settings()
    goal_kind = params.get("goal_kind") or "other"

    state = make_initial_state(
        run_id=run_id, user_id=user_id, goal_prompt=goal, goal_kind=goal_kind,
    )
    # Inject required intake answers so the planner doesn't gate on prereq_fix.
    rv = params.get("required_values") or {}
    if rv:
        state["prereq_spec"] = {
            **state["prereq_spec"],
            "required_values": rv,
        }

    async with AsyncPostgresSaver.from_conn_string(
        settings.SUPABASE_DATABASE_URL,
    ) as checkpointer:
        await checkpointer.setup()
        graph = build_real_graph(checkpointer=checkpointer)
        config = {"configurable": {"thread_id": run_id}}
        final = await graph.ainvoke(state, config=config)
        return {
            "status": final.get("status"),
            "wait_reason": final.get("wait_reason"),
            "cards": len(final.get("cards", [])),
            "plan_nodes": len(final.get("plan", [])),
        }


async def _resume_after_card(*, run_id: str, action: str) -> dict:
    from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
    from langgraph.types import Command
    from rova_agent.agents.graph import build_real_graph
    from rova_agent.settings import get_settings

    settings = get_settings()
    async with AsyncPostgresSaver.from_conn_string(
        settings.SUPABASE_DATABASE_URL,
    ) as checkpointer:
        graph = build_real_graph(checkpointer=checkpointer)
        config = {"configurable": {"thread_id": run_id}}
        final = await graph.ainvoke(Command(resume={"action": action}), config=config)
        return {
            "status": final.get("status"),
            "wait_reason": final.get("wait_reason"),
            "cards": len(final.get("cards", [])),
        }
