"""
system/chat.py — chat-message persistence helpers.

Phase 2 Slice 2e (commit 3). Chat is a first-class engine surface
alongside ``UISurface`` (system/ui.py). Migration 008 added
``public.chat_thread`` and ``public.chat_message`` with Realtime
broadcast on chat_message INSERT (Postgres Changes mode, mirroring
migration 007 for ui_surface_event).

This module provides one helper, ``post_agent_message``, that inserts
a single ``chat_message`` row. Two call shapes:

  1. **Standalone**: ``await post_agent_message(thread_id=..., content=...)``
     acquires its own connection from the pool. Used by API routes /
     CLI scripts that just want to post one message.

  2. **Inside an outer transaction**: pass an open ``conn`` so the
     INSERT runs in the caller's tx. This is the load-bearing path
     for the architect plan §2e atomicity rule — when the agent calls
     a ``ui_*`` tool mid-run, the spec patch and the corresponding
     ``chat_message{role:'agent', surface_event_id}`` insert must
     both land or neither does. ``system/ui.py:_persist_mutation``
     calls this helper with its open conn + ``surface_event_id`` so
     the patch event row id and the chat-message row land atomically.

Slice 2f will plumb ``chat_message_kwargs`` through the public
``replace`` / ``patch`` / ``set_data`` methods on ``UISurface``. For
now ``_persist_mutation`` accepts the kwarg and 2f's CareerOps
refactor consumes it. Slice 2e tests reach into ``_persist_mutation``
directly to prove the atomic path works.
"""

from __future__ import annotations

import json
import uuid
from typing import Any, Literal

import asyncpg
import structlog

from system.db import get_pool

__all__ = ["post_agent_message", "post_user_message", "ChatRole"]

logger = structlog.get_logger(__name__)

ChatRole = Literal["user", "agent", "system", "tool"]


async def post_agent_message(
    *,
    thread_id: str,
    content: str | None,
    surface_event_id: str | None = None,
    run_id: str | None = None,
    tool_call: dict[str, Any] | None = None,
    role: ChatRole = "agent",
    conn: asyncpg.Connection | None = None,
) -> str:
    """Insert one ``chat_message`` row and return its id.

    Designed to be callable two ways:
      * standalone — leave ``conn=None`` and we acquire from the pool.
      * inside an outer tx — pass the connection so the INSERT shares
        the caller's transaction (architect-plan atomicity rule).

    ``role`` defaults to ``"agent"`` because the load-bearing caller
    (system/ui.py:_persist_mutation) is the agent posting alongside
    a spec mutation. ``post_user_message`` is the convenience wrapper
    for the API-route path.
    """
    new_id = str(uuid.uuid4())
    sql = """
        INSERT INTO public.chat_message (
            id, thread_id, role, content, tool_call,
            surface_event_id, run_id
        ) VALUES (
            $1::uuid, $2::uuid, $3, $4, $5::jsonb, $6, $7
        )
        """
    args = (
        new_id,
        thread_id,
        role,
        content,
        json.dumps(tool_call) if tool_call is not None else None,
        _maybe_uuid(surface_event_id),
        _maybe_uuid(run_id),
    )

    if conn is not None:
        await conn.execute(sql, *args)
    else:
        pool = await get_pool()
        async with pool.acquire() as own_conn:
            await own_conn.execute(sql, *args)

    logger.info(
        "system.chat.message.posted",
        message_id=new_id,
        thread_id=thread_id,
        role=role,
        surface_event_id=surface_event_id,
        run_id=run_id,
        in_outer_tx=conn is not None,
    )
    return new_id


async def post_user_message(
    *,
    thread_id: str,
    content: str,
    conn: asyncpg.Connection | None = None,
) -> str:
    """Convenience wrapper for the API route — role='user'."""
    return await post_agent_message(
        thread_id=thread_id,
        content=content,
        role="user",
        conn=conn,
    )


def _maybe_uuid(s: str | None) -> str | None:
    """Pass-through for nullable uuid columns (asyncpg coerces strings)."""
    return s
