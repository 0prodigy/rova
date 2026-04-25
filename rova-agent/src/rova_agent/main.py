"""
FastAPI application factory for rova-agent.
T-P0: LangGraph + LiteLLM architecture (ADR-020, ADR-024).

Startup lifespan (in order):
  1. Configure structlog
  2. boot_observability()  — OTel TracerProvider + Langfuse client
  3. create_pool()         — asyncpg connection pool
  4. _mount_inngest()      — Inngest durable-functions router

Routes:
  GET  /health          — public; 200 + {"status": "ok", "db": "ok"|"degraded"}
  POST /goal            — create agent_runs row + fire Inngest event → {run_id}
  POST /api/inngest/*   — Inngest webhook (Inngest verifies its own signature)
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
from rova_agent.routes.health import router as health_router
from rova_agent.routes.goal import router as goal_router
from rova_agent.routes.tools import router as tools_router
from rova_agent.routes.cards import router as cards_router
from rova_agent.routes.skills import router as skills_router
from rova_agent.routes.admin import router as admin_router
from rova_agent.routes.goals import router as goals_router


# ── Logging setup ─────────────────────────────────────────────────────────────

def _cap_noisy_loggers() -> None:
    for name in ("httpcore", "h11", "httpx"):
        logging.getLogger(name).setLevel(logging.WARNING)


def _configure_logging(level: str = "INFO") -> None:
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.stdlib.add_log_level,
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
    logging.basicConfig(
        format="%(message)s",
        stream=sys.stdout,
        level=logging.getLevelName(level.upper()),
    )
    _cap_noisy_loggers()


_cap_noisy_loggers()

logger = structlog.get_logger(__name__)


# ── Lifespan ──────────────────────────────────────────────────────────────────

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

    # 3. Static tool collection — imported once at startup
    from rova_agent.tools import TOOLS
    app.state.tools = TOOLS
    logger.info("rova_agent.tools_loaded", count=len(TOOLS), names=[t.name for t in TOOLS])

    # 4. Inngest client on app state (used by /goal route)
    app.state.inngest_client = _build_inngest_client()

    logger.info("rova_agent.ready", env=settings.ENV)

    yield  # ──── application runs ────

    # B3: Close Playwright browser singleton (no-op if never initialised)
    from rova_agent.tools.web.browser_singleton import close_browser
    await close_browser()

    await close_pool()
    logger.info("rova_agent.shutdown")


# ── Inngest helpers ───────────────────────────────────────────────────────────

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


def _mount_inngest(app: FastAPI) -> None:
    """Mount Inngest webhook routes with all durable workflow functions."""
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


# ── App factory ────────────────────────────────────────────────────────────────

def create_app() -> FastAPI:
    app = FastAPI(
        title="Rova Agent Runtime",
        description="Rova AI agent service — LangGraph + Inngest + LiteLLM (T-P0)",
        version="0.2.0",
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url="/redoc",
    )

    app.include_router(health_router)
    app.include_router(goal_router)
    app.include_router(tools_router)
    app.include_router(cards_router)
    app.include_router(skills_router)
    app.include_router(admin_router)
    app.include_router(goals_router)
    _mount_inngest(app)

    return app


# ── Singleton ──────────────────────────────────────────────────────────────────
import sys as _sys

if "pytest" not in _sys.modules:
    app = create_app()
else:
    app = None  # type: ignore[assignment]
