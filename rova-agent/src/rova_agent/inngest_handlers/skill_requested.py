"""
Inngest handler for `rova/skill.request` events (Wave D1).

When a `request_skill` tool call publishes a skill_requests row + the locked
event, this handler instantiates a Coder and drives it through draft/test/PR.
"""
from __future__ import annotations

from typing import Any

import inngest
import structlog

from rova_agent.agents.coder import Coder

logger = structlog.get_logger(__name__)


async def handle_skill_request(*, event_data: dict) -> dict:
    """Pure async entrypoint usable from both Inngest function bodies and
    direct test calls. Returns a dict summarising the Coder's outcome."""
    coder = Coder()
    sig = (event_data.get("proposed_signature") or {})
    request = {
        "request_id": event_data.get("skill_request_id"),
        "name": sig.get("name") or "unknown",
        "intent": event_data.get("description", ""),
        "example_args": sig.get("args") or {},
        "example_return": sig.get("returns") or {},
    }
    result = await coder.run_request(
        request=request,
        run_id=event_data.get("run_id", ""),
        user_id=event_data.get("user_id", ""),
    )
    logger.info("skill_request.handled",
                 request_id=result.request_id, status=result.status,
                 tool_name=result.tool_name, attempts=result.attempts)
    return {
        "request_id": result.request_id,
        "tool_name": result.tool_name,
        "branch": result.branch_name,
        "pr_url": result.pr_url,
        "pr_skipped_reason": result.pr_skipped_reason,
        "status": result.status,
        "attempts": result.attempts,
    }


def register_skill_request_functions(client: inngest.Inngest) -> list[Any]:
    @client.create_function(
        fn_id="skill-request-handler",
        trigger=inngest.TriggerEvent(event="rova/skill.request"),
        retries=2,
    )
    async def skill_request_handler(ctx: inngest.Context, step: inngest.Step) -> dict:
        data = ctx.event.data or {}
        run_id: str = data.get("run_id", "")
        logger.info("skill_request.starting", run_id=run_id)
        result = await step.run(
            "drive-coder",
            lambda: handle_skill_request(event_data=data),
        )
        return {"run_id": run_id, **result}

    return [skill_request_handler]
