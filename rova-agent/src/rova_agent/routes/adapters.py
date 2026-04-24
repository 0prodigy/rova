"""
GET /adapters/capabilities

Returns the full capability matrix for all registered platform adapters.
Shape consumed by Next.js /api/adapters snapshot (brief 13):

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
    {"platform": "tiktok", "coming_soon": true, "capabilities": {...}},
    ...
  ]
}
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel

import structlog

from rova_agent.adapters.registry import get_registry

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/adapters", tags=["adapters"])


class CapabilityDetail(BaseModel):
    provider: str | None = None
    cost_tier: str | None = None


class PlatformCapabilityMap(BaseModel):
    platform: str
    coming_soon: bool
    capabilities: dict[str, CapabilityDetail | None]


class CapabilitiesResponse(BaseModel):
    platforms: list[PlatformCapabilityMap]


@router.get("/capabilities", response_model=CapabilitiesResponse)
async def list_capabilities() -> CapabilitiesResponse:
    """
    Return the platform × capability matrix from the live registry.

    Includes all 14 platforms: live ones with provider details, coming-soon
    platforms with coming_soon=true and null capabilities.
    """
    registry = get_registry()
    matrix = registry.capabilities_matrix()

    platforms = []
    for entry in matrix["platforms"]:
        cap_map: dict[str, CapabilityDetail | None] = {}
        for cap_name, detail in entry["capabilities"].items():
            if detail is None:
                cap_map[cap_name] = None
            else:
                cap_map[cap_name] = CapabilityDetail(
                    provider=detail.get("provider"),
                    cost_tier=detail.get("cost_tier"),
                )
        platforms.append(
            PlatformCapabilityMap(
                platform=entry["platform"],
                coming_soon=entry["coming_soon"],
                capabilities=cap_map,
            )
        )

    logger.info("adapters.capabilities.listed", platform_count=len(platforms))
    return CapabilitiesResponse(platforms=platforms)
