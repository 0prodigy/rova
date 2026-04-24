"""
HMAC-SHA256 request authentication middleware.

Every request to non-public routes must carry:
    X-Rova-Signature: sha256=<hex_digest>
    X-Rova-Timestamp: <unix_epoch_seconds>

The signature is computed as:
    HMAC-SHA256(key=ROVA_AGENT_SERVICE_TOKEN, msg=f"{timestamp}.{raw_body}")

Requests with timestamp skew > 60 seconds are rejected to prevent replay attacks.

Public routes (no signature required):
    GET /health
    POST /api/inngest  (Inngest verifies its own signature)
"""

from __future__ import annotations

import hashlib
import hmac
import time
from typing import Callable

from fastapi import Request, Response, status
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.types import ASGIApp

import structlog

logger = structlog.get_logger(__name__)

# Routes that bypass HMAC auth
_PUBLIC_PREFIXES = ("/health", "/api/inngest", "/docs", "/openapi.json", "/redoc")

MAX_SKEW_SECONDS = 60


class HMACAuthMiddleware(BaseHTTPMiddleware):
    """
    Starlette middleware that enforces HMAC-SHA256 signature verification.
    Uses ROVA_AGENT_SERVICE_TOKEN from settings.
    """

    def __init__(self, app: ASGIApp) -> None:
        super().__init__(app)

    async def dispatch(self, request: Request, call_next: Callable) -> Response:
        path = request.url.path

        # Allow public routes through without auth
        if any(path.startswith(prefix) for prefix in _PUBLIC_PREFIXES):
            return await call_next(request)

        # Dev bypass: if no service token configured, skip HMAC (local dev)
        from rova_agent.settings import get_settings
        if not get_settings().ROVA_AGENT_SERVICE_TOKEN:
            logger.debug("security.hmac.bypassed_dev_mode", path=path)
            return await call_next(request)

        # Verify signature
        error = await _verify_request(request)
        if error:
            logger.warning(
                "security.hmac.rejected",
                path=path,
                reason=error,
                remote=request.client.host if request.client else "unknown",
            )
            return JSONResponse(
                status_code=status.HTTP_401_UNAUTHORIZED,
                content={"detail": error},
            )

        return await call_next(request)


async def _verify_request(request: Request) -> str | None:
    """
    Return an error string if verification fails, None if OK.
    Reads body once and stores it on request.state for downstream handlers.
    """
    sig_header = request.headers.get("X-Rova-Signature", "")
    ts_header = request.headers.get("X-Rova-Timestamp", "")

    if not sig_header or not ts_header:
        return "Missing X-Rova-Signature or X-Rova-Timestamp header"

    # Timestamp skew check
    try:
        ts = int(ts_header)
    except ValueError:
        return "X-Rova-Timestamp must be a unix epoch integer"

    skew = abs(time.time() - ts)
    if skew > MAX_SKEW_SECONDS:
        return f"Timestamp skew {skew:.1f}s exceeds {MAX_SKEW_SECONDS}s limit"

    # Parse signature
    if not sig_header.startswith("sha256="):
        return "X-Rova-Signature must start with 'sha256='"
    provided_hex = sig_header[len("sha256="):]

    # Read body
    body = await request.body()
    # Cache body on state so downstream can read it again
    request.state.body = body

    # Compute expected HMAC
    from rova_agent.settings import get_settings
    token = get_settings().ROVA_AGENT_SERVICE_TOKEN
    message = f"{ts_header}.".encode() + body
    expected = hmac.new(token.encode(), message, hashlib.sha256).hexdigest()

    if not hmac.compare_digest(expected, provided_hex):
        return "Signature mismatch"

    return None


def sign_request(body: bytes, *, token: str) -> tuple[str, str]:
    """
    Generate (X-Rova-Timestamp, X-Rova-Signature) headers for outbound requests.
    Used by Next.js rova-agent-client.ts equivalent and test helpers.
    """
    ts = str(int(time.time()))
    message = f"{ts}.".encode() + body
    sig_hex = hmac.new(token.encode(), message, hashlib.sha256).hexdigest()
    return ts, f"sha256={sig_hex}"
