"""
Inngest function wrapping the smoke_goal LangGraph workflow.

Inngest provides the durable entry point (event-triggered, retryable).
LangGraph provides the inner checkpoint-resumable graph execution.

Event contract:
    name: "goal.submitted"
    data: {run_id: str, user_id: str, prompt: str}
"""

from __future__ import annotations

from typing import Any

import inngest
import structlog

logger = structlog.get_logger(__name__)


def register_smoke_goal_functions(client: inngest.Inngest) -> list[Any]:
    """Register the smoke-goal Inngest function. Returns list of functions for serve()."""

    @client.create_function(
        fn_id="smoke-goal",
        trigger=inngest.TriggerEvent(event="goal.submitted"),
        retries=2,
    )
    async def smoke_goal_handler(ctx: inngest.Context, step: inngest.Step) -> dict:
        """
        Inngest handler for goal.submitted events.
        Wraps run_smoke_goal() in an Inngest step for retry durability.
        """
        data = ctx.event.data or {}
        run_id: str = data.get("run_id", "")
        user_id: str = data.get("user_id", "smoke-test-user")
        prompt: str = data.get("prompt", "Hello from the smoke goal!")

        if not run_id:
            logger.error("smoke_goal.missing_run_id", event=ctx.event.name)
            raise ValueError("goal.submitted event missing run_id")

        logger.info("smoke_goal.starting", run_id=run_id, user_id=user_id)

        result = await step.run(
            "execute-smoke-graph",
            lambda: _run_graph(run_id=run_id, user_id=user_id, prompt=prompt),
        )

        logger.info("smoke_goal.complete", run_id=run_id)
        return {"run_id": run_id, "status": "complete"}

    return [smoke_goal_handler]


async def _run_graph(*, run_id: str, user_id: str, prompt: str) -> dict:
    """Thin async shim so step.run() can call our async graph runner."""
    from rova_agent.workflows.smoke_goal import run_smoke_goal
    return await run_smoke_goal(run_id=run_id, user_id=user_id, prompt=prompt)
