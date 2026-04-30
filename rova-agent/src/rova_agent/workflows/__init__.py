"""
Inngest durable functions for the Rova agent runtime.
T-P0: Skeleton — only smoke_goal workflow registered.
P1+ will register capability-specific workflows here.

Usage (in main.py _mount_inngest):
    from rova_agent.workflows import get_all_functions, get_inngest_client
    inngest_fastapi.serve(app, client=get_inngest_client(), functions=get_all_functions())
"""

from __future__ import annotations

from typing import Any

import inngest
import structlog

logger = structlog.get_logger(__name__)

_client: inngest.Inngest | None = None


def get_inngest_client() -> inngest.Inngest:
    """Return (or lazily create) the Inngest client singleton."""
    global _client
    if _client is None:
        from rova_agent.settings import get_settings

        settings = get_settings()
        _client = inngest.Inngest(
            app_id="rova-agent",
            event_key=settings.INNGEST_EVENT_KEY,
            signing_key=settings.INNGEST_SIGNING_KEY,
            is_production=settings.is_production(),
        )
    return _client


def get_all_functions() -> list[Any]:
    """
    Collect all Inngest functions for mounting via serve().
    Called once at startup by _mount_inngest in main.py.
    """
    from rova_agent.workflows.smoke_goal_inngest import register_smoke_goal_functions
    from rova_agent.workflows.goal_activated import register_goal_activated_functions
    from rova_agent.workflows.integrity_cron import register_integrity_cron_functions
    from rova_agent.workflows.heartbeat_cron import register_heartbeat_cron_functions
    from rova_agent.workflows.run_control import register_run_control_functions
    from rova_agent.workflows.match_scoring import register_match_scoring_functions
    from rova_agent.inngest_handlers.skill_requested import register_skill_request_functions

    client = get_inngest_client()

    functions: list[Any] = []
    functions.extend(register_smoke_goal_functions(client))
    functions.extend(register_goal_activated_functions(client))
    functions.extend(register_integrity_cron_functions(client))
    functions.extend(register_heartbeat_cron_functions(client))
    functions.extend(register_run_control_functions(client))
    functions.extend(register_match_scoring_functions(client))
    functions.extend(register_skill_request_functions(client))

    logger.info("workflows.registered", count=len(functions))
    return functions
