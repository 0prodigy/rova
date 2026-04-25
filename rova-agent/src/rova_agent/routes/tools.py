"""
GET /tools — List all active registered tools (consumed by F7 skill browser).

Returns: [{name, description, args_schema, requires_capability, safe_class, ...}]

One OTel span per request via FastAPI auto-instrumentation (ADR-028).
Auth: Supabase session via getAuthUser is enforced at the gateway/middleware
layer; this route is read-only and safe for authenticated users.
"""

from __future__ import annotations

from typing import Any

import structlog
from fastapi import APIRouter

from rova_agent.tools.registry.runtime import get_registry

logger = structlog.get_logger(__name__)

router = APIRouter()


@router.get("/tools", tags=["tools"])
async def list_tools() -> list[dict[str, Any]]:
    """
    Return all active registered tools.

    Disabled tools (disabled_at IS NOT NULL in DB) are excluded.
    Tools that are locally registered (stubs, tests) are included if present.
    """
    registry = get_registry()
    tools = registry.list()
    logger.info("routes.tools.list", count=len(tools))
    return tools
