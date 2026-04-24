"""
Platform adapter layer (ADR-006 / brief 21 — LinkedIn slice).

Public surface:
  - Capability, Platform, ProviderMeta — enum/types from base
  - Error classes: AdapterError, CapabilityMissing, CapabilityDegraded,
    RateLimitExceeded, PlatformComingSoon, AuthExpired,
    TransientPlatformError, PermanentPlatformError, PaidEndpointForbidden
  - Result models: PostResult, CommentResult, DmResult, FollowResult,
    AnalyticsResult, SearchResult
  - AdapterRegistry, get_registry, set_registry — from registry module
  - init_registry — from config (call once at startup)

Usage:
    from rova_agent.adapters import get_registry, Capability, Platform

    registry = get_registry()
    factory = registry.get(Platform.LINKEDIN, Capability.POSTS)
    # P5: provider = factory(user_id=user_id, account_id=account_id, pool=pool)
    # result = await provider.post(content="Hello LinkedIn", publish_now=True)
"""

from rova_agent.adapters.base import (
    AdapterError,
    AnalyticsResult,
    AuthExpired,
    Capability,
    CapabilityDegraded,
    CapabilityMissing,
    CommentResult,
    CostTier,
    DmResult,
    FollowResult,
    PaidEndpointForbidden,
    PermanentPlatformError,
    Platform,
    PlatformComingSoon,
    PostResult,
    ProviderMeta,
    RateLimitExceeded,
    SearchResult,
    TransientPlatformError,
)
from rova_agent.adapters.registry import AdapterRegistry, get_registry, set_registry

__all__ = [
    # Types
    "Capability",
    "Platform",
    "CostTier",
    "ProviderMeta",
    # Results
    "PostResult",
    "CommentResult",
    "DmResult",
    "FollowResult",
    "AnalyticsResult",
    "SearchResult",
    # Errors
    "AdapterError",
    "CapabilityMissing",
    "CapabilityDegraded",
    "RateLimitExceeded",
    "PlatformComingSoon",
    "AuthExpired",
    "TransientPlatformError",
    "PermanentPlatformError",
    "PaidEndpointForbidden",
    # Registry
    "AdapterRegistry",
    "get_registry",
    "set_registry",
]
