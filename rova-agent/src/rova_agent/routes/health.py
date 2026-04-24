"""
GET /health — public health check endpoint.

Returns:
    {"status": "ok", "git_sha": "<sha>", "db": "ok"|"degraded"}

No auth required. OTel span auto-emitted by FastAPI instrumentation.
"""

from __future__ import annotations

import os

import structlog
from fastapi import APIRouter
from fastapi.responses import JSONResponse

from rova_agent.db import ping

logger = structlog.get_logger(__name__)

router = APIRouter()

GIT_SHA = os.environ.get("GIT_SHA", "unknown")


@router.get("/health", tags=["infra"])
async def health() -> JSONResponse:
    db_ok = await ping()

    payload = {
        "status": "ok",
        "git_sha": GIT_SHA,
        "db": "ok" if db_ok else "degraded",
    }

    logger.info("health.checked", **payload)
    return JSONResponse(content=payload, status_code=200)
