"""
GET /health

Returns:
    {
        "status": "ok",
        "git_sha": "<sha>",
        "agno_storage": "ok" | "degraded",
        "db": "ok" | "degraded"
    }

This route is public (no HMAC required). Grafana and Modal health checks use it.
An OTel span is emitted per the rova.http.* convention (auto via FastAPI instrumentation).
"""

from __future__ import annotations

import os

from fastapi import APIRouter
from fastapi.responses import JSONResponse

import structlog

from rova_agent.agno_runtime import storage_status
from rova_agent.db import ping

logger = structlog.get_logger(__name__)

router = APIRouter()

GIT_SHA = os.environ.get("GIT_SHA", "unknown")


@router.get("/health", tags=["infra"])
async def health() -> JSONResponse:
    db_ok = await ping()
    agno_ok = storage_status()

    payload = {
        "status": "ok",
        "git_sha": GIT_SHA,
        "agno_storage": agno_ok,
        "db": "ok" if db_ok else "degraded",
    }

    # Return 200 even if storage is degraded — avoids restart loops.
    # Alerts are driven by the agno_storage field in Grafana.
    logger.info("health.checked", **payload)
    return JSONResponse(content=payload, status_code=200)
