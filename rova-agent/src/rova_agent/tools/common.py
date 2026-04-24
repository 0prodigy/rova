"""
Shared tool infrastructure: contextvars, tool_hooks, typed errors.

Per brief 22 / agno-production-patterns-2026.md §6:
- Every tool writes an OTel span named  tool.<name>
- Every tool writes an agent_observations row (observe_hook)
- Every tool goes through cost_meter_hook where applicable
- user_id mismatch raises UserIdMismatch before execution

Hook contract:
    A hook is an async callable (name, kwargs, call_next) -> result.
    call_next(**kwargs) executes the underlying tool function.
    Hooks are composed left-to-right by the @tool decorator.
"""

from __future__ import annotations

import contextvars
import uuid
from typing import Any, Callable, Awaitable
import structlog

logger = structlog.get_logger(__name__)

# ── Contextvars shared across a single Inngest step ───────────────────────

run_id_var: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "run_id", default=None
)
user_id_var: contextvars.ContextVar[str | None] = contextvars.ContextVar(
    "user_id", default=None
)


def set_run_context(*, run_id: str, user_id: str) -> None:
    """Call at the start of an Inngest step to wire contextvars."""
    run_id_var.set(run_id)
    user_id_var.set(user_id)


# ── Typed errors ─────────────────────────────────────────────────────────


class UserIdMismatch(Exception):
    """Raised when tool's user_id arg doesn't match session's user_id."""

    def __init__(self, tool_name: str, expected: str, got: str) -> None:
        super().__init__(
            f"[{tool_name}] user_id mismatch: session has '{expected}', tool received '{got}'"
        )
        self.tool_name = tool_name
        self.expected = expected
        self.got = got


class ToolExecutionError(Exception):
    """Wraps unexpected errors from tool execution."""

    def __init__(self, tool_name: str, cause: Exception) -> None:
        super().__init__(f"[{tool_name}] execution failed: {cause}")
        self.tool_name = tool_name
        self.cause = cause


# ── OTel hook ─────────────────────────────────────────────────────────────


async def otel_hook(
    tool_name: str,
    kwargs: dict[str, Any],
    call_next: Callable[..., Awaitable[Any]],
) -> Any:
    """
    Wraps every tool call in an OTel span named  tool.<tool_name>.
    Attaches rova.user_id and rova.run_id from contextvars or kwargs.
    """
    try:
        from rova_agent.observability.otel import get_tracer
        tracer = get_tracer()
    except RuntimeError:
        # OTel not yet initialised (e.g. unit tests); run without span
        return await call_next(**kwargs)

    user_id = kwargs.get("user_id") or user_id_var.get() or "unknown"
    run_id = run_id_var.get() or "unknown"

    with tracer.start_as_current_span(f"tool.{tool_name}") as span:
        span.set_attribute("rova.service", "agent")
        span.set_attribute("rova.user_id", user_id)
        span.set_attribute("rova.run_id", run_id)
        span.set_attribute("rova.tool.name", tool_name)
        try:
            result = await call_next(**kwargs)
            span.set_attribute("rova.tool.success", True)
            return result
        except Exception as exc:
            span.set_attribute("rova.tool.success", False)
            span.set_attribute("rova.tool.error", str(exc))
            raise


# ── Observe hook (writes agent_observations row) ──────────────────────────


async def observe_hook(
    tool_name: str,
    kwargs: dict[str, Any],
    call_next: Callable[..., Awaitable[Any]],
) -> Any:
    """
    Writes one agent_observations row after every tool call.
    Written in the same asyncpg connection as any side-effects where
    feasible; falls back to a separate connection if pool unavailable.
    """
    user_id = kwargs.get("user_id") or user_id_var.get()
    run_id = run_id_var.get()
    observation_id = str(uuid.uuid4())
    ok = True
    error_msg: str | None = None
    result: Any = None

    try:
        result = await call_next(**kwargs)
    except Exception as exc:
        ok = False
        error_msg = str(exc)
        raise
    finally:
        await _write_observation(
            observation_id=observation_id,
            tool_name=tool_name,
            user_id=user_id,
            run_id=run_id,
            ok=ok,
            error=error_msg,
        )

    return result


async def _write_observation(
    *,
    observation_id: str,
    tool_name: str,
    user_id: str | None,
    run_id: str | None,
    ok: bool,
    error: str | None,
) -> None:
    try:
        from rova_agent.db import get_pool
        pool = await get_pool()
        async with pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO agent_observations
                    (id, tool_name, user_id, run_id, ok, error, created_at)
                VALUES
                    ($1, $2, $3, $4, $5, $6, now())
                ON CONFLICT (id) DO NOTHING
                """,
                observation_id,
                tool_name,
                user_id,
                run_id,
                ok,
                error,
            )
    except Exception as exc:
        # Never let observation write crash the tool
        logger.warning(
            "observe_hook.write_failed",
            tool=tool_name,
            error=str(exc),
        )


# ── Cost-meter hook ───────────────────────────────────────────────────────


async def cost_meter_hook(
    tool_name: str,
    kwargs: dict[str, Any],
    call_next: Callable[..., Awaitable[Any]],
) -> Any:
    """
    Passthrough hook: cost is recorded inside individual tools via
    record_usage() / RunCostMeter. This hook exists as the declared
    position in tool_hooks so the order is explicit; it currently
    adds a structured log line per call.
    """
    user_id = kwargs.get("user_id") or user_id_var.get() or "unknown"
    run_id = run_id_var.get()

    logger.debug(
        "cost_meter_hook.enter",
        tool=tool_name,
        user_id=user_id,
        run_id=run_id,
    )
    result = await call_next(**kwargs)
    logger.debug("cost_meter_hook.exit", tool=tool_name)
    return result


# ── Idempotency hook ──────────────────────────────────────────────────────


async def idempotency_hook(
    tool_name: str,
    kwargs: dict[str, Any],
    call_next: Callable[..., Awaitable[Any]],
) -> Any:
    """
    Logs idempotency_key if present; individual tools enforce idempotency
    in their DB inserts (ON CONFLICT DO NOTHING). This hook records the
    key for audit purposes.
    """
    ikey = kwargs.get("idempotency_key")
    if ikey:
        logger.debug(
            "idempotency_hook",
            tool=tool_name,
            idempotency_key=ikey,
        )
    return await call_next(**kwargs)


# ── Composed hook list (order matters: idempotency -> otel -> observe -> cost) ──

TOOL_HOOKS = [idempotency_hook, otel_hook, observe_hook, cost_meter_hook]


# ── user_id guard (call inside every tool before side-effects) ────────────


def assert_user_id(tool_name: str, provided: str) -> None:
    """
    Assert that the tool's user_id arg matches the session's user_id.
    Raises UserIdMismatch if they differ (when session user_id is set).
    """
    session_uid = user_id_var.get()
    if session_uid is not None and session_uid != provided:
        raise UserIdMismatch(tool_name=tool_name, expected=session_uid, got=provided)
