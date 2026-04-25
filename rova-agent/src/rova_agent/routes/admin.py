"""
Admin routes (Wave D4) — service-role gated.

POST /admin/tools/reload   — re-import the tools package, recompute TOOLS.
"""
from __future__ import annotations

import importlib
from typing import Any

import structlog
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/admin", tags=["admin"])


class ReloadResponse(BaseModel):
    added: list[str]
    removed: list[str]
    total: int


def _service_role_or_401(authorization: str | None) -> None:
    from rova_agent.settings import get_settings

    settings = get_settings()
    expected = settings.SUPABASE_SERVICE_ROLE_KEY
    if not expected:
        raise HTTPException(status_code=401, detail="service role not configured")
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="missing bearer token")
    if authorization.removeprefix("Bearer ").strip() != expected:
        raise HTTPException(status_code=401, detail="bad service role")


@router.post("/tools/reload", response_model=ReloadResponse)
async def reload_tools(
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> ReloadResponse:
    _service_role_or_401(authorization)

    import rova_agent.tools as tools_pkg

    before = {t.name for t in getattr(tools_pkg, "TOOLS", [])}
    importlib.reload(tools_pkg)
    after = {t.name for t in getattr(tools_pkg, "TOOLS", [])}

    added = sorted(after - before)
    removed = sorted(before - after)
    total = len(after)
    logger.info("admin.tools_reloaded", added=added, removed=removed, total=total)
    return ReloadResponse(added=added, removed=removed, total=total)
