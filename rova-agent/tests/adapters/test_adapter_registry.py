"""
Unit tests for AdapterRegistry.

Covers:
  - get("linkedin", cap) returns correct factory for every cap
  - analytics → Apify, not Zernio
  - coming-soon platforms raise PlatformComingSoon
  - unknown (platform, capability) raises CapabilityMissing
  - instagram capabilities raise CapabilityMissing (stub not registered)
  - capabilities_matrix() returns 14-platform JSON
"""

from __future__ import annotations

import pytest

from rova_agent.adapters.base import (
    Capability,
    CapabilityMissing,
    Platform,
    PlatformComingSoon,
)
from rova_agent.adapters.config import build_registry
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


@pytest.fixture()
def registry():
    return build_registry()


# ── LinkedIn capability routing ───────────────────────────────────────────────

def test_linkedin_posts_is_zernio(registry):
    factory = registry.get(Platform.LINKEDIN, Capability.POSTS)
    assert factory is LinkedInZernioProvider.factory


def test_linkedin_comments_is_zernio(registry):
    factory = registry.get(Platform.LINKEDIN, Capability.COMMENTS)
    assert factory is LinkedInZernioProvider.factory


def test_linkedin_dms_is_zernio(registry):
    factory = registry.get(Platform.LINKEDIN, Capability.DMS)
    assert factory is LinkedInZernioProvider.factory


def test_linkedin_follow_is_zernio(registry):
    factory = registry.get(Platform.LINKEDIN, Capability.FOLLOW)
    assert factory is LinkedInZernioProvider.factory


def test_linkedin_analytics_is_apify_not_zernio(registry):
    """Analytics MUST route to Apify, NEVER to Zernio paid endpoints."""
    factory = registry.get(Platform.LINKEDIN, Capability.ANALYTICS)
    assert factory is LinkedInApifyAnalyticsProvider.factory
    # Explicitly assert it is NOT the Zernio factory
    assert factory is not LinkedInZernioProvider.factory


def test_linkedin_search_is_tavily(registry):
    factory = registry.get(Platform.LINKEDIN, Capability.SEARCH)
    assert factory is LinkedInTavilySearchProvider.factory


# ── String-based lookup ───────────────────────────────────────────────────────

def test_string_platform_and_capability(registry):
    factory = registry.get("linkedin", "posts")
    assert factory is LinkedInZernioProvider.factory


# ── Instagram stub: CapabilityMissing ─────────────────────────────────────────

def test_instagram_raises_capability_missing(registry):
    """Instagram stub has capability_supported=False → not registered."""
    with pytest.raises(CapabilityMissing):
        registry.get(Platform.INSTAGRAM, Capability.POSTS)


# ── Coming-soon platforms ─────────────────────────────────────────────────────

@pytest.mark.parametrize("platform", [
    "twitter",
    "tiktok",
    "youtube",
    "facebook",
    "pinterest",
    "threads",
    "bluesky",
    "reddit",
    "snapchat",
    "telegram",
    "whatsapp",
    "google_business",
])
def test_coming_soon_raises(registry, platform):
    with pytest.raises(PlatformComingSoon):
        registry.get(platform, "posts")


# ── Unknown pair raises CapabilityMissing ─────────────────────────────────────

def test_unknown_platform_raises(registry):
    with pytest.raises(CapabilityMissing):
        registry.get("myspace", "posts")


def test_unknown_capability_raises(registry):
    with pytest.raises(CapabilityMissing):
        registry.get("linkedin", "telepathy")


# ── capabilities_matrix ───────────────────────────────────────────────────────

def test_capabilities_matrix_has_14_platforms(registry):
    matrix = registry.capabilities_matrix()
    assert len(matrix["platforms"]) == 14


def test_capabilities_matrix_linkedin_not_coming_soon(registry):
    matrix = registry.capabilities_matrix()
    linkedin = next(p for p in matrix["platforms"] if p["platform"] == "linkedin")
    assert linkedin["coming_soon"] is False


def test_capabilities_matrix_linkedin_analytics_provider(registry):
    matrix = registry.capabilities_matrix()
    linkedin = next(p for p in matrix["platforms"] if p["platform"] == "linkedin")
    analytics = linkedin["capabilities"]["analytics"]
    assert analytics is not None
    assert analytics["provider"] == "apify_linkedin"
    assert analytics["cost_tier"] == "our_compute"


def test_capabilities_matrix_tiktok_coming_soon(registry):
    matrix = registry.capabilities_matrix()
    tiktok = next(p for p in matrix["platforms"] if p["platform"] == "tiktok")
    assert tiktok["coming_soon"] is True


def test_capabilities_matrix_linkedin_posts_zernio(registry):
    matrix = registry.capabilities_matrix()
    linkedin = next(p for p in matrix["platforms"] if p["platform"] == "linkedin")
    posts = linkedin["capabilities"]["posts"]
    assert posts["provider"] == "zernio"
    assert posts["cost_tier"] == "vendor_free"
