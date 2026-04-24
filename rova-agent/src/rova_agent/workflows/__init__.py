"""
Inngest durable functions for the Rova agent runtime.

This module mounts all workflow functions into the Inngest client.
Import order is important — state.py and idempotency.py have no cross-deps;
goal_loop.py depends on both; f07/f08 depend on goal_loop; triggers/crons are independent.

The guardrails module (brief 28) is a hard dependency of goal_loop.py.
If rova_agent.guardrails is not installed, import of this package will fail
with a clear ImportError rather than a silent stub.

Usage (in main.py _mount_inngest):
    from rova_agent.workflows import get_all_functions, get_inngest_client
    inngest_fastapi.serve(app, client=get_inngest_client(), functions=get_all_functions())
"""

from __future__ import annotations

from typing import Any

import inngest
import structlog

logger = structlog.get_logger(__name__)

# Module-level Inngest client singleton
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
    Collect and return all Inngest functions for mounting via serve().

    Called once at startup by _mount_inngest in main.py.
    Any import error here propagates to startup (fast-fail).

    Registration order matters for event routing:
    - generic_goal runs LAST so F-07/F-08 dedicated handlers get first pick.
    - triggers runs FIRST to ensure agent_run rows exist before goal functions fire.
    """
    from rova_agent.workflows.f07_linkedin import register_f07_functions
    from rova_agent.workflows.f08_instagram import register_f08_functions
    from rova_agent.workflows.generic_goal import register_generic_functions
    from rova_agent.workflows.triggers import register_trigger_functions
    from rova_agent.workflows.crons import register_cron_functions

    client = get_inngest_client()

    functions = []
    functions.extend(register_trigger_functions(client))
    functions.extend(register_f07_functions(client))
    functions.extend(register_f08_functions(client))
    functions.extend(register_generic_functions(client))
    functions.extend(register_cron_functions(client))

    logger.info("workflows.registered", count=len(functions))
    return functions
