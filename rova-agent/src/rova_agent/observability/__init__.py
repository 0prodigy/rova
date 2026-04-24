"""
Observability initialisation — OTel + Langfuse.
T-P0: removed openlit; LiteLLM handles LLM-call traces via its callback.
"""

from __future__ import annotations

import structlog

from rova_agent.observability.otel import init_otel, get_tracer
from rova_agent.observability.langfuse_client import init_langfuse, get_langfuse

logger = structlog.get_logger(__name__)

__all__ = ["init_otel", "get_tracer", "init_langfuse", "get_langfuse", "boot_observability"]

# langfuse_trace removed in T-P0 — Langfuse v4 uses decorator-based tracing.
# Direct agent observations use agent_observations table (ADR-028 §Layer-2).


def boot_observability() -> None:
    """
    Initialise all observability in correct order.
    Called once from FastAPI lifespan before any routes are served.
    """
    init_otel()
    init_langfuse()
    logger.info("observability.booted")
