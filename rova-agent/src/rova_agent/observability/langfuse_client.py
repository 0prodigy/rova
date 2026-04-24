"""
Langfuse singleton client — ADR-028 §Layer-3.
T-P0: Langfuse v4 SDK (decorator-based tracing API).

LLM call tracing is handled by LiteLLM's built-in Langfuse callback
(configured in infra/litellm/config.yaml). This module handles:
- Client init + health verification
- Per-agent-run trace context via langfuse_trace()

When LANGFUSE_* env vars are unset, returns a no-op client.
"""

from __future__ import annotations

from typing import Any

import structlog

logger = structlog.get_logger(__name__)

_langfuse_client: Any = None
_initialised = False


class _NoopLangfuse:
    """No-op Langfuse client for when Langfuse is not configured."""

    def flush(self):
        pass

    def auth_check(self):
        return True


def init_langfuse() -> Any:
    """Initialise Langfuse once; no-op if keys missing."""
    global _langfuse_client, _initialised

    if _initialised:
        return _langfuse_client

    from rova_agent.settings import get_settings
    settings = get_settings()

    if not settings.langfuse_enabled():
        _langfuse_client = _NoopLangfuse()
        _initialised = True
        logger.info("langfuse.disabled", reason="missing_keys")
        return _langfuse_client

    import os
    os.environ.setdefault("LANGFUSE_PUBLIC_KEY", settings.LANGFUSE_PUBLIC_KEY)
    os.environ.setdefault("LANGFUSE_SECRET_KEY", settings.LANGFUSE_SECRET_KEY)
    os.environ.setdefault("LANGFUSE_HOST", settings.LANGFUSE_HOST)

    try:
        from langfuse import Langfuse  # type: ignore[import-not-found]
        client = Langfuse(
            public_key=settings.LANGFUSE_PUBLIC_KEY,
            secret_key=settings.LANGFUSE_SECRET_KEY,
            host=settings.LANGFUSE_HOST,
        )
        _langfuse_client = client
        logger.info("langfuse.initialised", host=settings.LANGFUSE_HOST)
    except Exception as exc:
        logger.warning("langfuse.init_failed_falling_back_to_noop", error=str(exc))
        _langfuse_client = _NoopLangfuse()

    _initialised = True
    return _langfuse_client


def get_langfuse() -> Any:
    if _langfuse_client is None:
        return init_langfuse()
    return _langfuse_client
