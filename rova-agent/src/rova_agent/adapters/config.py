"""
Adapter registry configuration.
T-P0: No platform providers registered — all platforms surface as "Coming soon"
until capability tiles land in P5 (ADR-021, ADR-031).

Platform adapters are accelerators (ADR-031), not prerequisites.
"""

from __future__ import annotations

import structlog

logger = structlog.get_logger(__name__)


def init_registry() -> None:
    """
    Initialise the adapter registry.
    P0: empty registry — no platform adapters registered.
    P5+ will register Bluesky, Meta Graph, LinkedIn, Twitter adapters.
    """
    logger.info("adapters.registry.empty", note="platform adapters land in P5")
