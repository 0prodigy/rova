"""
AdapterRegistry — runtime (platform, capability) → provider resolution.

ADR-006 / 16-adapters.md §3.

Key invariants:
  - Every (platform, capability) pair resolves to exactly one provider.
  - Coming-soon platforms raise PlatformComingSoon, not KeyError.
  - Unknown (platform, capability) pairs raise CapabilityMissing.
  - providers with capability_supported=False are never dispatched.
  - capabilities_matrix() returns JSON consumable by Next.js /api/adapters.
"""

from __future__ import annotations

from typing import Any

import structlog

from rova_agent.adapters.base import (
    Capability,
    CapabilityMissing,
    Platform,
    PlatformComingSoon,
    ProviderMeta,
)

logger = structlog.get_logger(__name__)

# Platforms that are UI-visible but have no backend implementation yet.
COMING_SOON_PLATFORMS: frozenset[Platform] = frozenset(
    [
        Platform.FACEBOOK,
        Platform.TWITTER,
        Platform.TIKTOK,
        Platform.YOUTUBE,
        Platform.PINTEREST,
        Platform.THREADS,
        Platform.BLUESKY,
        Platform.REDDIT,
        Platform.SNAPCHAT,
        Platform.TELEGRAM,
        Platform.WHATSAPP,
        Platform.GOOGLE_BUSINESS,
    ]
)


class AdapterRegistry:
    """
    Resolves (platform, capability) to a provider factory function.

    Provider factories are callables that accept **kwargs and return a provider
    instance. Callers must supply user_id + any platform-specific kwargs.
    """

    def __init__(self) -> None:
        self._registry: dict[tuple[Platform, Capability], Any] = {}
        self._meta: dict[tuple[Platform, Capability], ProviderMeta] = {}

    def register(
        self,
        platform: Platform,
        capability: Capability,
        factory: Any,
        meta: ProviderMeta,
    ) -> None:
        """
        Register a provider factory for (platform, capability).

        factory: callable(**kwargs) -> provider instance.
        If factory.capability_supported is False, registration is skipped
        and the pair remains missing (raises CapabilityMissing at resolve time).
        """
        # Check stub guard — do not register disabled providers
        if hasattr(factory, "capability_supported") and not factory.capability_supported:
            logger.debug(
                "registry.skip_stub",
                platform=platform.value,
                capability=capability.value,
                factory=getattr(factory, "__name__", str(factory)),
            )
            return

        # Also guard on the class's capability_supported attribute (class-level)
        if (
            isinstance(factory, type)
            and hasattr(factory, "capability_supported")
            and not factory.capability_supported
        ):
            logger.debug(
                "registry.skip_stub_class",
                platform=platform.value,
                capability=capability.value,
            )
            return

        self._registry[(platform, capability)] = factory
        self._meta[(platform, capability)] = meta
        logger.debug(
            "registry.registered",
            platform=platform.value,
            capability=capability.value,
            provider=meta.name,
            cost_tier=meta.cost_tier,
        )

    def get(self, platform: Platform | str, capability: Capability | str) -> Any:
        """
        Return the provider factory for (platform, capability).

        Raises PlatformComingSoon for known-coming-soon platforms.
        Raises CapabilityMissing for unknown or unregistered pairs.
        """
        # Normalise to enum members
        if isinstance(platform, str):
            try:
                platform = Platform(platform)
            except ValueError:
                raise CapabilityMissing(
                    f"Unknown platform '{platform}'"
                )
        if isinstance(capability, str):
            try:
                capability = Capability(capability)
            except ValueError:
                raise CapabilityMissing(
                    f"Unknown capability '{capability}'"
                )

        if platform in COMING_SOON_PLATFORMS:
            raise PlatformComingSoon(
                f"Platform '{platform.value}' is coming soon — no providers registered."
            )

        key = (platform, capability)
        factory = self._registry.get(key)
        if factory is None:
            raise CapabilityMissing(
                f"No provider registered for ({platform.value}, {capability.value})"
            )
        return factory

    def capabilities_matrix(self) -> dict:
        """
        Return JSON-serialisable capability matrix for /api/adapters/capabilities.

        Shape consumed by Next.js /api/adapters snapshot:
        {
          "platforms": [
            {
              "platform": "linkedin",
              "coming_soon": false,
              "capabilities": {
                "posts":     {"provider": "zernio",        "cost_tier": "vendor_free"},
                "analytics": {"provider": "apify_linkedin","cost_tier": "our_compute"},
                ...
              }
            },
            ...
          ]
        }
        """
        # Collect live platforms
        live_platforms: set[Platform] = set()
        for p, _ in self._registry:
            live_platforms.add(p)

        entries = []

        for platform in live_platforms:
            caps: dict[str, dict] = {}
            for cap in Capability:
                key = (platform, cap)
                meta = self._meta.get(key)
                if meta:
                    caps[cap.value] = {
                        "provider": meta.name,
                        "cost_tier": meta.cost_tier,
                    }
                else:
                    caps[cap.value] = {"provider": None, "cost_tier": None}

            entries.append(
                {
                    "platform": platform.value,
                    "coming_soon": False,
                    "capabilities": caps,
                }
            )

        # Add coming-soon stubs
        for platform in sorted(COMING_SOON_PLATFORMS, key=lambda p: p.value):
            entries.append(
                {
                    "platform": platform.value,
                    "coming_soon": True,
                    "capabilities": {cap.value: None for cap in Capability},
                }
            )

        return {"platforms": entries}


# ── Module-level singleton ────────────────────────────────────────────────────

_registry: AdapterRegistry | None = None


def get_registry() -> AdapterRegistry:
    """Return the module-level registry singleton. config.py populates it."""
    global _registry
    if _registry is None:
        _registry = AdapterRegistry()
    return _registry


def set_registry(r: AdapterRegistry) -> None:
    """Override the singleton (used in tests and config.py)."""
    global _registry
    _registry = r
