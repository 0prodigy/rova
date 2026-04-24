"""
Langfuse singleton client + openlit bridge.

When LANGFUSE_* env vars are unset (local dev mode), we return a no-op client so
every call site can keep its `with langfuse_trace(...)` blocks unchanged.
"""

from __future__ import annotations

import contextlib
import structlog
from typing import Any

logger = structlog.get_logger(__name__)

_langfuse_client: Any = None
_initialised = False


class _NoopTrace:
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def update(self, *a, **kw):
        pass

    def end(self, *a, **kw):
        pass


class _NoopLangfuse:
    def trace(self, *a, **kw) -> _NoopTrace:
        return _NoopTrace()

    def flush(self):
        pass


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
    os.environ.setdefault("LANGFUSE_PUBLIC_KEY", settings.LANGFUSE_PUBLIC_KEY or "")
    os.environ.setdefault("LANGFUSE_SECRET_KEY", settings.LANGFUSE_SECRET_KEY or "")
    os.environ.setdefault("LANGFUSE_HOST", settings.LANGFUSE_HOST)

    try:
        from langfuse import get_client  # type: ignore[import-not-found]
        client = get_client()
        _langfuse_client = client

        try:
            import openlit  # type: ignore[import-not-found]
            openlit.init(
                tracer=client._otel_tracer,  # type: ignore[attr-defined]
                disable_batch=False,
            )
            logger.info("langfuse.openlit.bridged")
        except Exception as exc:
            logger.warning("langfuse.openlit.bridge_failed", error=str(exc))

        try:
            trace = client.trace(name="rova-agent.boot", metadata={"event": "service_startup"})
            trace.update(output={"status": "ok"})
        except Exception as exc:
            logger.warning("langfuse.heartbeat.failed", error=str(exc))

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


def langfuse_trace(
    name: str,
    *,
    run_id: str | None = None,
    user_id: str | None = None,
    stage: str | None = None,
    attempt: int | None = None,
    metadata: dict | None = None,
) -> Any:
    client = get_langfuse()
    if isinstance(client, _NoopLangfuse):
        return _NoopTrace()
    meta = metadata or {}
    if stage:
        meta["stage"] = stage
    if attempt is not None:
        meta["attempt"] = attempt
    return client.trace(
        name=name,
        user_id=user_id,
        session_id=run_id,
        metadata=meta,
    )
