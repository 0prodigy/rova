"""
Agno DB + adapter registry setup for Agno 2.5.

Per ADR-001:
- PostgresDb with schema="agno_sessions"
- Tables created by infra/supabase/migrations/014_agno_storage.sql

AdapterRegistry protocol is declared here so brief 21 can implement it
without circular imports.
"""

from __future__ import annotations

import asyncio
from typing import Any, Protocol, runtime_checkable
from uuid import UUID

import structlog

logger = structlog.get_logger(__name__)

# ── Table name constants ─────────────────────────────────────────────────
AGNO_SESSIONS_SCHEMA = "agno_sessions"
AGNO_SESSION_TABLE = "agno_agent_sessions"
AGENT_MEMORY_LONG_TABLE = "agent_memory_long"


# ── Adapter registry protocol ─────────────────────────────────────────────

@runtime_checkable
class PlatformAdapter(Protocol):
    platform: str
    capabilities: frozenset[str]

    def can(self, capability: str) -> bool: ...


class AdapterRegistry(Protocol):
    def register(self, adapter: PlatformAdapter) -> None: ...
    def resolve(self, platform: str, capability: str) -> PlatformAdapter: ...
    def list_capabilities(self, platform: str) -> frozenset[str]: ...


# ── Agno DB singleton ────────────────────────────────────────────────────

_db: Any = None
_storage_ok: bool = False


def _get_db_url() -> str:
    from rova_agent.settings import get_settings
    return get_settings().SUPABASE_DB_URL


def get_team_storage() -> Any:
    """Return the singleton PostgresDb for agent/team sessions."""
    global _db
    if _db is None:
        _db = _build_db()
    return _db


# Backward compat alias
get_agent_storage = get_team_storage


def _build_db() -> Any:
    from agno.db.postgres import PostgresDb  # type: ignore[import-untyped]

    return PostgresDb(
        db_url=_get_db_url(),
        db_schema=AGNO_SESSIONS_SCHEMA,
        session_table=AGNO_SESSION_TABLE,
    )


async def ping_storage() -> bool:
    global _storage_ok
    try:
        db = get_team_storage()
        # Quick health check — try to read sessions
        await asyncio.to_thread(db.read_sessions)
        _storage_ok = True
        return True
    except Exception as exc:
        logger.warning("agno_storage.ping_failed", error=str(exc))
        _storage_ok = False
        return False


def storage_status() -> str:
    return "ok" if _storage_ok else "degraded"


async def initialise_storage() -> None:
    ok = await ping_storage()
    if ok:
        logger.info("agno_storage.ready", schema=AGNO_SESSIONS_SCHEMA)
    else:
        logger.warning(
            "agno_storage.degraded",
            hint="Run infra/supabase/migrations/014_agno_storage.sql first",
        )
