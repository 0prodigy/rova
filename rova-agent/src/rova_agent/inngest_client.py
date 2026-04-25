"""
rova_agent.inngest_client — Singleton Inngest client for event emission.

This module is the single authoritative source for the Inngest client used
by tools and workflows. It reads INNGEST_BASE_URL, INNGEST_EVENT_KEY, and
INNGEST_SIGNING_KEY from settings so that local dev (inngest-dev:8288) and
production cloud are both handled correctly.

The existing rova_agent.workflows.__init__.get_inngest_client() re-exports
from here so there is exactly one client instance process-wide.

Usage::

    from rova_agent.inngest_client import get_client

    client = get_client()
    await client.send(inngest.Event(name="rova/some.event", data={...}))
"""

from __future__ import annotations

import inngest
import structlog

logger = structlog.get_logger(__name__)

_client: inngest.Inngest | None = None


def get_client() -> inngest.Inngest:
    """Return (or lazily create) the module-level Inngest singleton.

    Reads settings at first call; subsequent calls return the cached instance.
    Safe to call from any context (tools, workflows, tests).
    """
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
        logger.debug(
            "inngest_client.created",
            base_url=settings.INNGEST_BASE_URL,
            is_production=settings.is_production(),
        )
    return _client


def reset_client() -> None:
    """Reset the singleton (for testing only)."""
    global _client
    _client = None
