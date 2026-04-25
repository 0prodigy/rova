"""
rova_agent.tools.dispatcher — The ONLY authorised entry point for tool invocation.

Per P1-tickets-v3 F2 contract and PRINCIPLES.md §3 (observability):
  Every tool call is:
    1. Looked up in the registry (returns unknown_tool if not found).
    2. Validated via the tool's args_schema (Pydantic v2).
    3. Idempotency-checked: same (run_id, action_id) returns the cached result.
    4. Invoked.
    5. Writes one agent_observations row in the same logical step.

Direct tool.invoke() calls from agent code are a review-blocker.

Usage::

    from rova_agent.tools.dispatcher import dispatch

    result = await dispatch(
        "web_search",
        {"query": "foo", "max_results": 5},
        run_id="...",
        tick=3,
        user_id="...",
        action_id="...",   # caller-supplied uuid4 for idempotency
    )
"""

from __future__ import annotations

import hashlib
import json
import time
import uuid
from datetime import datetime, timezone
from typing import Any

import structlog

from rova_agent.tools.protocol import ToolResult
from rova_agent.tools.registry.runtime import get_registry

logger = structlog.get_logger(__name__)


async def dispatch(
    name: str,
    args_dict: dict[str, Any],
    *,
    run_id: str,
    tick: int,
    user_id: str,
    action_id: str | None = None,
) -> ToolResult:
    """
    Validate, idempotency-check, invoke a tool, and write agent_observations.

    Args:
        name:       Registered tool name.
        args_dict:  Raw dict of args (validated against tool.args_schema).
        run_id:     Agent run UUID (for trace correlation and idempotency).
        tick:       Monotonic run tick (for agent_observations).
        user_id:    User UUID (for RLS and cost caps).
        action_id:  Caller-supplied idempotency UUID. Auto-generated if None.

    Returns:
        ToolResult — always (no exceptions propagate from this function).
    """
    if action_id is None:
        action_id = str(uuid.uuid4())

    # 1. Registry lookup
    registry = get_registry()
    tool = registry.get(name)
    if tool is None:
        result = ToolResult(ok=False, error="unknown_tool", elapsed_ms=0)
        await _write_observation(
            run_id=run_id,
            tick=tick,
            user_id=user_id,
            tool_name=name,
            args_dict=args_dict,
            action_id=action_id,
            result=result,
        )
        return result

    # 2. Idempotency check — return cached result if action already executed
    idempotency_key = f"dispatch:{run_id}:{action_id}"
    cached = await _get_cached_result(idempotency_key)
    if cached is not None:
        logger.info(
            "dispatcher.idempotent_hit",
            name=name,
            run_id=run_id,
            action_id=action_id,
        )
        return cached

    # 3. Invoke via registry (which handles validation internally)
    t0 = time.monotonic()
    result = await registry.invoke(
        name,
        args_dict,
        run_id=run_id,
        user_id=user_id,
        action_id=action_id,
    )
    if result.elapsed_ms == 0:
        # Registry may not have set elapsed_ms — set it here if unset
        result = result.model_copy(
            update={"elapsed_ms": int((time.monotonic() - t0) * 1000)}
        )

    logger.info(
        "dispatcher.invoked",
        name=name,
        run_id=run_id,
        action_id=action_id,
        ok=result.ok,
        elapsed_ms=result.elapsed_ms,
    )

    # 4. Write agent_observations + cache idempotency result
    await _write_observation(
        run_id=run_id,
        tick=tick,
        user_id=user_id,
        tool_name=name,
        args_dict=args_dict,
        action_id=action_id,
        result=result,
    )

    return result


# ── Internals ─────────────────────────────────────────────────────────────────

def _args_hash(args_dict: dict[str, Any]) -> str:
    """SHA-256 of the JSON-serialised args for the obs content field."""
    raw = json.dumps(args_dict, sort_keys=True, default=str)
    return hashlib.sha256(raw.encode()).hexdigest()[:16]


async def _get_cached_result(idempotency_key: str) -> ToolResult | None:
    """
    Return a cached ToolResult if a completed dispatch observation exists,
    else None.
    """
    from rova_agent.db import get_pool

    try:
        pool = await get_pool()
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT output_json
                FROM agent_observations
                WHERE idempotency_key = $1
                LIMIT 1
                """,
                idempotency_key,
            )
    except Exception as exc:
        logger.warning("dispatcher.cache_check_failed", error=str(exc))
        return None

    if row is None:
        return None

    try:
        raw = row["output_json"]
        if isinstance(raw, str):
            data = json.loads(raw)
        elif raw is None:
            return None
        else:
            data = dict(raw)
        return ToolResult(**data)
    except Exception as exc:
        logger.warning("dispatcher.cache_parse_failed", error=str(exc))
        return None


async def _write_observation(
    *,
    run_id: str,
    tick: int,
    user_id: str,
    tool_name: str,
    args_dict: dict[str, Any],
    action_id: str,
    result: ToolResult,
) -> None:
    """
    Write one agent_observations row for this dispatch.

    Uses the minimal fields present in agent_observations (idempotency_key,
    stage, kind, content_json, output_json, observed_at). Legacy required
    columns (thought, tick, node_id, action, outcome) are filled with
    placeholder values to satisfy the table's NOT NULL constraints.

    Designed to be best-effort — errors are logged but do not raise.
    """
    from rova_agent.db import get_pool

    idempotency_key = f"dispatch:{run_id}:{action_id}"
    obs_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc)

    content = {
        "tool": tool_name,
        "args_hash": _args_hash(args_dict),
        "action_id": action_id,
    }
    output = result.model_dump()

    try:
        pool = await get_pool()
        async with pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO agent_observations (
                    id, run_id, user_id, tick, node_id,
                    thought, action, outcome,
                    stage, kind, idempotency_key,
                    content_json, output_json, observed_at
                )
                VALUES (
                    $1, $2::uuid, $3::uuid, $4, $5,
                    $6, $7, $8,
                    $9, $10, $11,
                    $12, $13, $14
                )
                ON CONFLICT (idempotency_key)
                WHERE idempotency_key IS NOT NULL
                DO NOTHING
                """,
                obs_id,
                run_id,
                user_id,
                tick,
                f"tool:{tool_name}",
                f"tool:{tool_name}",                   # thought (≤200 chars, required)
                json.dumps({"tool": tool_name, "args_hash": content["args_hash"]}),
                json.dumps({"ok": result.ok, "error": result.error}),
                "tool_dispatch",                        # stage
                "action",                               # kind
                idempotency_key,
                json.dumps(content),
                json.dumps(output),
                now,
            )
    except Exception as exc:
        logger.error(
            "dispatcher.obs_write_failed",
            run_id=run_id,
            tool=tool_name,
            action_id=action_id,
            error=str(exc),
        )
