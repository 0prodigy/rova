"""
FastAPI application factory for rova-agent.

Startup lifespan (in order):
  1. Configure structlog
  2. init_otel()          — OTel TracerProvider + auto-instrumentation
  3. init_langfuse()      — Langfuse client + openlit bridge
  4. create_pool()        — asyncpg connection pool (direct PG, not pooler)
  5. initialise_storage() — Agno PostgresStorage ping
  6. Mount Inngest handler

Shutdown lifespan:
  1. close_pool()

Routes:
  GET  /health              — public; no HMAC (security.py allowlist)
  GET  /adapters/capabilities — stub; brief 21 fills registry
  POST /runs                — create+dispatch agent run (HMAC required)
  GET  /runs/{run_id}       — poll run status (HMAC required)
  POST /api/inngest/*       — Inngest webhook (Inngest verifies its own sig)
"""

from __future__ import annotations

import logging
import sys
from contextlib import asynccontextmanager
from typing import AsyncGenerator

import structlog
from fastapi import FastAPI

from rova_agent.observability import boot_observability
from rova_agent.db import create_pool, close_pool
from rova_agent.agno_runtime import initialise_storage
from rova_agent.security import HMACAuthMiddleware
from rova_agent.routes.health import router as health_router
from rova_agent.routes.runs import router as runs_router
from rova_agent.routes.adapters import router as adapters_router
from rova_agent.routes.corrections import router as corrections_router


# ── Logging setup (structlog + stdlib bridge) ─────────────────────────────

def _cap_noisy_third_party_loggers() -> None:
    """httpcore logs every TCP/TLS/HTTP11 step at DEBUG when the root log level is DEBUG."""
    for name in ("httpcore", "h11"):
        logging.getLogger(name).setLevel(logging.WARNING)


def _configure_logging(level: str = "INFO") -> None:
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.stdlib.add_log_level,
            # `add_logger_name` requires a stdlib logger; we use PrintLogger below
            # so it would fail. Omit it — the logger module path is included in
            # each call site anyway via structlog.get_logger(__name__).
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.processors.StackInfoRenderer(),
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(
            logging.getLevelName(level.upper())
        ),
        context_class=dict,
        logger_factory=structlog.PrintLoggerFactory(sys.stdout),
        cache_logger_on_first_use=True,
    )
    # Bridge stdlib logging into structlog so uvicorn + asyncpg logs are captured
    logging.basicConfig(
        format="%(message)s",
        stream=sys.stdout,
        level=logging.getLevelName(level.upper()),
    )
    _cap_noisy_third_party_loggers()


_cap_noisy_third_party_loggers()

# ── Inngest client + functions ────────────────────────────────────────────

def _build_inngest_client():
    from rova_agent.settings import get_settings
    import inngest

    settings = get_settings()
    return inngest.Inngest(
        app_id="rova-agent",
        event_key=settings.INNGEST_EVENT_KEY,
        signing_key=settings.INNGEST_SIGNING_KEY,
        is_production=settings.is_production(),
    )


# ── Lifespan ──────────────────────────────────────────────────────────────

logger = structlog.get_logger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    from rova_agent.settings import get_settings

    settings = get_settings()
    _configure_logging(settings.LOG_LEVEL)

    logger.info("rova_agent.starting", env=settings.ENV)

    # 1. OTel must come first so all subsequent calls are traced
    boot_observability()

    # 2. Async DB pool
    pool = await create_pool()
    app.state.pool = pool

    # 3. Agno storage health check
    await initialise_storage()

    # 4. Adapter registry (brief 21 — LinkedIn provider wiring)
    from rova_agent.adapters.config import init_registry
    init_registry()

    # 5. Inngest client stored on app state (handler mounts separately)
    app.state.inngest_client = _build_inngest_client()

    logger.info("rova_agent.ready", env=settings.ENV)

    yield  # ──── application runs ────

    # Shutdown
    await close_pool()
    logger.info("rova_agent.shutdown")


# ── App factory ───────────────────────────────────────────────────────────

def create_app() -> FastAPI:
    app = FastAPI(
        title="Rova Agent Runtime",
        description="AI agent service for Rova — Agno + Inngest + FastAPI on Modal",
        version="0.1.0",
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url="/redoc",
    )

    # HMAC auth middleware — public routes are allowlisted inside the middleware
    app.add_middleware(HMACAuthMiddleware)

    # Routes
    app.include_router(health_router)
    app.include_router(runs_router)
    app.include_router(adapters_router)
    app.include_router(corrections_router)

    # Mount Inngest webhook handler at /api/inngest
    # Functions list is empty here — brief 27 registers durable functions
    _mount_inngest(app)

    return app


def _mount_inngest(app: FastAPI) -> None:
    """Mount Inngest webhook routes with all durable workflow functions (brief 27)."""
    try:
        import inngest.fast_api as inngest_fastapi

        from rova_agent.workflows import get_inngest_client, get_all_functions

        client = get_inngest_client()
        functions = get_all_functions()

        inngest_fastapi.serve(
            app,
            client=client,
            functions=functions,
        )
        logger.info("inngest.mounted", path="/api/inngest", function_count=len(functions))
    except Exception as exc:
        logger.warning("inngest.mount_failed", error=str(exc))


# ── Singleton app instance (used by uvicorn + modal_app.py) ──────────────
# Guard: only build the module-level singleton when running as a server,
# not during test collection. Tests call create_app() directly.
import sys as _sys

if "pytest" not in _sys.modules:
    app = create_app()
else:
    # Provide a placeholder so `from rova_agent.main import app` doesn't break
    # in test helpers that import it. Tests use create_app() to build fresh instances.
    app = None  # type: ignore[assignment]
