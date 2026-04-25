"""
rova_agent.tools.registry.runtime — ToolRegistry: load, list, invoke, hot-reload.

The registry:
1. Maintains an in-memory dict of name → Tool instance.
2. Loads tools from the DB `tool_registry` table on demand.
3. Excludes tools where `disabled_at IS NOT NULL`.
4. Supports local registration (for tests, inline stubs, or B2–B6 registration).
5. Hot-reload via asyncpg LISTEN/NOTIFY on channel "tool_registry_update".
6. Exposes invoke() which delegates to Tool.invoke().

This is NOT the dispatcher — it does not write agent_observations or enforce
idempotency. The dispatcher (tools/dispatcher.py) wraps the registry.

Usage::

    from rova_agent.tools.registry.runtime import get_registry

    registry = get_registry()
    await registry.load_from_db()

    tools = registry.list()
    result = await registry.invoke("web_search", {"query": "foo"}, run_id=..., user_id=..., action_id=...)
"""

from __future__ import annotations

import asyncio
import importlib
import inspect
import logging
import time
from typing import Any

import structlog

from rova_agent.tools.protocol import Tool, ToolResult

logger = structlog.get_logger(__name__)


def _import_tool_class(implementation_path: str) -> type[Tool] | None:
    """
    Dynamically import a Tool subclass given 'module.path:ClassName'.

    The path format is: ``rova_agent.tools.shell.bash_exec:BashExecTool``
    If no colon is present, the module itself is inspected for the first
    non-abstract Tool subclass.

    Returns the class, or None if import fails or the class is not a Tool.
    """
    if ":" in implementation_path:
        module_path, class_name = implementation_path.rsplit(":", 1)
    else:
        module_path = implementation_path
        class_name = None

    try:
        module = importlib.import_module(module_path)
    except ImportError as exc:
        logger.warning(
            "tool_registry.import_failed",
            implementation_path=implementation_path,
            error=str(exc),
        )
        return None

    if class_name:
        cls = getattr(module, class_name, None)
        if cls is None:
            logger.warning(
                "tool_registry.class_not_found",
                implementation_path=implementation_path,
                class_name=class_name,
            )
            return None
    else:
        # Walk module members to find first concrete Tool subclass
        cls = None
        for _name, obj in inspect.getmembers(module, inspect.isclass):
            if (
                issubclass(obj, Tool)
                and obj is not Tool
                and not inspect.isabstract(obj)
                and hasattr(obj, "name")
                and hasattr(obj, "invoke")
            ):
                cls = obj
                break
        if cls is None:
            logger.warning(
                "tool_registry.no_tool_class_found",
                implementation_path=implementation_path,
            )
            return None

    if not (inspect.isclass(cls) and issubclass(cls, Tool)):
        logger.warning(
            "tool_registry.not_a_tool_subclass",
            implementation_path=implementation_path,
            cls=str(cls),
        )
        return None

    return cls


class ToolRegistry:
    """
    In-memory tool registry.

    Thread-safety: asyncio single-thread model assumed (FastAPI/Uvicorn).
    Reload is safe because dict replacement is atomic in CPython.
    """

    def __init__(self) -> None:
        self._tools: dict[str, Tool] = {}
        self._db_rows: dict[str, dict[str, Any]] = {}  # name → raw DB row
        self._listen_task: asyncio.Task | None = None  # type: ignore[type-arg]
        self._loaded = False

    # ── Registration ────────────────────────────────────────────────────────

    def register_local(self, tool_class: type[Tool]) -> None:
        """
        Register a tool class directly (no DB row required).

        Used by tests, smoke scripts, and by B2–B6 modules that call
        ``get_registry().register_local(MyTool)`` at import time.

        Raises ValueError if another tool with the same name is already registered.
        """
        name = tool_class.name
        if name in self._tools:
            existing = type(self._tools[name])
            if existing is not tool_class:
                raise ValueError(
                    f"Tool name conflict: '{name}' already registered by {existing.__qualname__}. "
                    f"Cannot register {tool_class.__qualname__}."
                )
            return  # idempotent re-registration of the same class
        instance = tool_class()
        self._tools[name] = instance
        logger.info("tool_registry.registered_local", name=name, cls=tool_class.__qualname__)

    # ── DB load ──────────────────────────────────────────────────────────────

    async def load_from_db(self) -> None:
        """
        Query `tool_registry` table, dynamically import each implementation_path,
        and populate the in-memory registry.

        Skips rows where ``disabled_at IS NOT NULL``.
        Skips rows whose implementation_path cannot be imported (logged as warning).

        Safe to call multiple times (idempotent: merges new rows, does not evict
        locally-registered tools unless a DB row with the same name exists).
        """
        from rova_agent.db import get_pool

        try:
            pool = await get_pool()
        except Exception as exc:
            logger.warning("tool_registry.db_unavailable", error=str(exc))
            self._loaded = True
            return

        try:
            async with pool.acquire() as conn:
                rows = await conn.fetch(
                    """
                    SELECT
                        id, name, version, category, description,
                        input_schema, output_schema, implementation_path,
                        sandbox_required, auth_required, auth_keys,
                        disabled_at, created_by_skill_id
                    FROM tool_registry
                    WHERE disabled_at IS NULL
                    ORDER BY name
                    """
                )
        except Exception as exc:
            logger.warning("tool_registry.db_query_failed", error=str(exc))
            self._loaded = True
            return

        loaded = 0
        for row in rows:
            name = row["name"]
            impl_path = row["implementation_path"]

            cls = _import_tool_class(impl_path)
            if cls is None:
                # Tool module not yet created (B2–B6 not shipped) — skip silently
                logger.debug(
                    "tool_registry.skipped_missing_impl",
                    name=name,
                    implementation_path=impl_path,
                )
                continue

            # Validate name matches
            if not hasattr(cls, "name") or cls.name != name:
                logger.warning(
                    "tool_registry.name_mismatch",
                    db_name=name,
                    cls_name=getattr(cls, "name", "<missing>"),
                    implementation_path=impl_path,
                )
                continue

            self._tools[name] = cls()
            self._db_rows[name] = dict(row)
            loaded += 1
            logger.info("tool_registry.loaded_from_db", name=name, impl=impl_path)

        self._loaded = True
        logger.info("tool_registry.load_complete", total_in_db=len(rows), loaded=loaded)

    # ── Query ────────────────────────────────────────────────────────────────

    def list(self) -> list[dict[str, Any]]:
        """
        Return a list of dicts describing all registered (non-disabled) tools.

        Each dict has: name, description, args_schema (JSON schema), category,
        requires_capability, safe_class.
        """
        result = []
        for name, tool in self._tools.items():
            entry: dict[str, Any] = {
                "name": name,
                "description": tool.description,
                "args_schema": tool.args_schema.model_json_schema(),
                "requires_capability": tool.requires_capability,
                "safe_class": tool.safe_class,
            }
            # Add registry metadata if available from DB row
            db_row = self._db_rows.get(name)
            if db_row:
                entry["version"] = db_row.get("version", "1.0.0")
                entry["category"] = db_row.get("category", "custom")
                entry["sandbox_required"] = db_row.get("sandbox_required", True)
            result.append(entry)
        return sorted(result, key=lambda x: x["name"])

    def get(self, name: str) -> Tool | None:
        """Return the Tool instance by name, or None if not registered or disabled."""
        return self._tools.get(name)

    # ── Invocation ───────────────────────────────────────────────────────────

    async def invoke(
        self,
        name: str,
        args: dict[str, Any],
        *,
        run_id: str,
        user_id: str,
        action_id: str,
    ) -> ToolResult:
        """
        Validate args and invoke the named tool.

        Does NOT write agent_observations — that is the dispatcher's responsibility.

        Returns ToolResult(ok=False, error="unknown_tool") for unknown names.
        Returns ToolResult(ok=False, error="validation_error: ...") on Pydantic failure.
        """
        tool = self._tools.get(name)
        if tool is None:
            return ToolResult(ok=False, error="unknown_tool", elapsed_ms=0)

        # Validate args via the tool's schema
        try:
            validated = tool.args_schema(**args)
        except Exception as exc:
            return ToolResult(ok=False, error=f"validation_error: {exc}", elapsed_ms=0)

        t0 = time.monotonic()
        try:
            result = await tool.invoke(
                validated, run_id=run_id, user_id=user_id, action_id=action_id
            )
        except Exception as exc:
            elapsed = int((time.monotonic() - t0) * 1000)
            logger.error(
                "tool_registry.invoke_error",
                name=name,
                run_id=run_id,
                error=str(exc),
            )
            return ToolResult(ok=False, error=str(exc), elapsed_ms=elapsed)

        return result

    # ── Hot-reload ───────────────────────────────────────────────────────────

    async def reload(self) -> None:
        """
        Reload the registry from the DB.

        Replaces in-memory tool entries with freshly-imported classes.
        Locally-registered tools (not in DB) are preserved.
        """
        logger.info("tool_registry.reload_start")
        before = set(self._tools.keys())

        # Re-query DB (load_from_db merges, not replaces — clear DB-sourced entries first)
        db_names = set(self._db_rows.keys())
        for name in db_names:
            self._tools.pop(name, None)
            self._db_rows.pop(name, None)

        await self.load_from_db()
        after = set(self._tools.keys())
        logger.info(
            "tool_registry.reload_complete",
            added=sorted(after - before),
            removed=sorted(before - after),
        )

    async def start_hot_reload(self) -> None:
        """
        Start a background LISTEN/NOTIFY listener on channel 'tool_registry_update'.

        Any NOTIFY on that channel triggers a registry reload.
        Safe to call multiple times (idempotent).
        """
        if self._listen_task is not None and not self._listen_task.done():
            return  # already running

        self._listen_task = asyncio.get_event_loop().create_task(
            self._listen_loop(), name="tool_registry_listen"
        )
        logger.info("tool_registry.hot_reload_started")

    async def stop_hot_reload(self) -> None:
        """Cancel the background LISTEN task (e.g. on shutdown)."""
        if self._listen_task and not self._listen_task.done():
            self._listen_task.cancel()
            try:
                await self._listen_task
            except asyncio.CancelledError:
                pass
            self._listen_task = None
        logger.info("tool_registry.hot_reload_stopped")

    async def _listen_loop(self) -> None:
        """
        Internal coroutine: acquire a dedicated asyncpg connection, LISTEN on
        'tool_registry_update', and reload the registry on each notification.

        Falls back to polling every 60 s if the LISTEN connection fails.
        """
        from rova_agent.db import get_pool

        backoff = 5
        while True:
            try:
                pool = await get_pool()
                async with pool.acquire() as conn:
                    await conn.add_listener("tool_registry_update", self._on_notify)
                    logger.info("tool_registry.listening", channel="tool_registry_update")
                    # Block indefinitely; notification callback fires on NOTIFY
                    while True:
                        await asyncio.sleep(60)  # heartbeat; real wakeup via callback
            except asyncio.CancelledError:
                logger.info("tool_registry.listen_cancelled")
                return
            except Exception as exc:
                logger.warning(
                    "tool_registry.listen_error",
                    error=str(exc),
                    retry_in_s=backoff,
                )
                await asyncio.sleep(backoff)
                backoff = min(backoff * 2, 120)

    def _on_notify(
        self,
        connection: Any,
        pid: int,
        channel: str,
        payload: str,
    ) -> None:
        """Called by asyncpg when a NOTIFY arrives on tool_registry_update."""
        logger.info(
            "tool_registry.notify_received",
            channel=channel,
            payload=payload,
            pid=pid,
        )
        asyncio.get_event_loop().create_task(self.reload(), name="tool_registry_reload")


# ── Module-level singleton ────────────────────────────────────────────────────

_registry: ToolRegistry | None = None


def get_registry() -> ToolRegistry:
    """Return the module-level singleton ToolRegistry (creates if not yet initialised)."""
    global _registry
    if _registry is None:
        _registry = ToolRegistry()
    return _registry
