"""
Adapter registry wiring — registers all concrete providers at import time.

Import this module once at app startup (main.py lifespan) to populate
the module-level registry singleton used by all routes and agents.

LinkedIn providers:
  - posts/comments/dms/follow → LinkedInZernioProvider
  - analytics (primary)       → LinkedInApifyAnalyticsProvider
  - analytics (fallback)      → LinkedInJoeyismAnalyticsProvider (registered as secondary)
  - search                    → LinkedInTavilySearchProvider

Instagram providers:
  - posts/comments/dms/follow → InstagramZernioProvider
  - analytics                 → PaidEndpointForbidden (Zernio paid-tier; not registered)
  - search                    → PaidEndpointForbidden (not available via Zernio free tier)
"""

from __future__ import annotations

import structlog

from rova_agent.adapters.base import Capability, Platform
from rova_agent.adapters.providers.instagram_zernio import InstagramZernioProvider
from rova_agent.adapters.providers.linkedin_analytics_apify import (
    LinkedInApifyAnalyticsProvider,
)
from rova_agent.adapters.providers.linkedin_analytics_joeyism import (
    LinkedInJoeyismAnalyticsProvider,
)
from rova_agent.adapters.providers.linkedin_search_tavily import (
    LinkedInTavilySearchProvider,
)
from rova_agent.adapters.providers.linkedin_zernio import LinkedInZernioProvider
from rova_agent.adapters.registry import AdapterRegistry, set_registry

logger = structlog.get_logger(__name__)


def build_registry() -> AdapterRegistry:
    """
    Construct and return a fully wired AdapterRegistry.

    Called once at startup; result is stored as the module singleton via
    set_registry(). Tests can call this to get a fresh registry.
    """
    registry = AdapterRegistry()

    # ── LinkedIn ──────────────────────────────────────────────────────────────

    registry.register(
        Platform.LINKEDIN,
        Capability.POSTS,
        LinkedInZernioProvider.factory,
        LinkedInZernioProvider.meta,
    )
    registry.register(
        Platform.LINKEDIN,
        Capability.COMMENTS,
        LinkedInZernioProvider.factory,
        LinkedInZernioProvider.meta,
    )
    registry.register(
        Platform.LINKEDIN,
        Capability.DMS,
        LinkedInZernioProvider.factory,
        LinkedInZernioProvider.meta,
    )
    registry.register(
        Platform.LINKEDIN,
        Capability.FOLLOW,
        LinkedInZernioProvider.factory,
        LinkedInZernioProvider.meta,
    )
    registry.register(
        Platform.LINKEDIN,
        Capability.ANALYTICS,
        LinkedInApifyAnalyticsProvider.factory,
        LinkedInApifyAnalyticsProvider.meta,
    )
    registry.register(
        Platform.LINKEDIN,
        Capability.SEARCH,
        LinkedInTavilySearchProvider.factory,
        LinkedInTavilySearchProvider.meta,
    )

    # ── Instagram ─────────────────────────────────────────────────────────────

    registry.register(
        Platform.INSTAGRAM,
        Capability.POSTS,
        InstagramZernioProvider.factory,
        InstagramZernioProvider.meta,
    )
    registry.register(
        Platform.INSTAGRAM,
        Capability.COMMENTS,
        InstagramZernioProvider.factory,
        InstagramZernioProvider.meta,
    )
    registry.register(
        Platform.INSTAGRAM,
        Capability.DMS,
        InstagramZernioProvider.factory,
        InstagramZernioProvider.meta,
    )
    registry.register(
        Platform.INSTAGRAM,
        Capability.FOLLOW,
        InstagramZernioProvider.factory,
        InstagramZernioProvider.meta,
    )
    # analytics + search deliberately NOT registered (Zernio paid-tier / unsupported)
    # → CapabilityMissing raised at resolve time, agent routes elsewhere.

    logger.info("adapters.registry.built", live_platforms=["linkedin", "instagram"])
    return registry


def init_registry() -> AdapterRegistry:
    """Build and install the global registry singleton. Call once at startup."""
    r = build_registry()
    set_registry(r)
    logger.info("adapters.registry.installed")
    return r
