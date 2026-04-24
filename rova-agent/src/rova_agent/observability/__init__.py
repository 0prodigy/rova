"""
Observability initialisation — OTel + Langfuse via openlit.

Call order in lifespan:
    init_otel()        # must be first; sets global TracerProvider
    init_langfuse()    # wires langfuse._otel_tracer into openlit

Per ADR-004 and agno-production-patterns-2026.md §8.
"""

from __future__ import annotations

import logging

import structlog

from rova_agent.observability.otel import init_otel, get_tracer
from rova_agent.observability.langfuse_client import init_langfuse, get_langfuse

logger = structlog.get_logger(__name__)

__all__ = ["init_otel", "get_tracer", "init_langfuse", "get_langfuse", "boot_observability"]


def boot_observability() -> None:
    """
    Initialise all observability components in the correct order.
    Called once from the FastAPI lifespan before any routes are served.
    """
    init_otel()
    init_langfuse()
    logger.info("observability.booted", otel=True, langfuse=True)
