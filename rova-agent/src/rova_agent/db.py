"""
Async Postgres connection pool for rova-agent.
T-P0: updated to use SUPABASE_DATABASE_URL (ADR-020 — direct postgres, not transaction pooler).

Usage:
    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch("SELECT 1")
"""

from __future__ import annotations

import asyncpg
import structlog

logger = structlog.get_logger(__name__)

_pool: asyncpg.Pool | None = None


async def create_pool() -> asyncpg.Pool:
    """Create and return the asyncpg connection pool. Called once at startup."""
    global _pool
    if _pool is not None:
        return _pool

    from rova_agent.settings import get_settings
    settings = get_settings()

    pool = await asyncpg.create_pool(
        dsn=settings.SUPABASE_DATABASE_URL,
        min_size=2,
        max_size=10,
        command_timeout=30,
        init=_init_connection,
    )
    _pool = pool
    logger.info("db.pool.created", min_size=2, max_size=10)
    return pool


async def _init_connection(conn: asyncpg.Connection) -> None:
    """Per-connection init: register pgvector codec."""
    try:
        await conn.execute("CREATE EXTENSION IF NOT EXISTS vector")
    except Exception:
        pass  # Extension may already exist
    await conn.set_type_codec(
        "vector",
        encoder=lambda v: str(v),
        decoder=lambda s: [float(x) for x in s.strip("[]").split(",") if x],
        schema="public",
        format="text",
    )


async def get_pool() -> asyncpg.Pool:
    """Return the pool, creating if needed."""
    if _pool is None:
        return await create_pool()
    return _pool


async def close_pool() -> None:
    """Gracefully close the pool at shutdown."""
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None
        logger.info("db.pool.closed")


async def ping(pool: asyncpg.Pool | None = None) -> bool:
    """Return True if the DB is reachable, False otherwise."""
    try:
        p = pool or await get_pool()
        async with p.acquire() as conn:
            result = await conn.fetchval("SELECT 1")
        return result == 1
    except Exception as exc:
        logger.warning("db.ping.failed", error=str(exc))
        return False
