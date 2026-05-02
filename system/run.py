"""
system/run.py — open/close `agent_runs` rows per product invocation.

Phase 1 Slice 1c: `public.agent_observations` requires a non-null
`run_id` (FK to `public.agent_runs`) and `user_id` (FK to `public.profiles`).
Each product invocation that wants to write observations or learnings needs
an `agent_runs` row first.

Two callers across this slice — CareerOps run handler (commit #5/#8) and
SEO Auditor finalize backport (commit #9) — would otherwise duplicate the
INSERT. Build the helper now.

The `product_surface` column on `agent_runs` is the natural product-scope
field; we set it to `product.slug` so runs across products are queryable
by surface. `goal_type='user_defined'` so the FK enum doesn't reject.

Usage:

    run_id = await open_run(
        product=PRODUCT,
        user_id=request.user_id,  # threaded from auth — no dev-user fallback
        goal="Find AI/Full-stack roles in India",
    )
    try:
        ...do work...
        await close_run(run_id, status="done")
    except Exception as exc:
        await close_run(run_id, status="failed", error=str(exc))
        raise
"""

from __future__ import annotations

import uuid
from typing import Literal

import structlog

from system.db import get_pool
from system.product import Product

__all__ = ["open_run", "close_run"]

logger = structlog.get_logger(__name__)

RunStatus = Literal["done", "failed", "cancelled"]


async def open_run(
    *,
    product: Product,
    user_id: str,
    goal: str,
    thread_id: str | None = None,
) -> str:
    """
    Insert one `public.agent_runs` row in status='running'. Returns the
    run_id (uuid string). Caller must invoke `close_run` with a terminal
    status.

    user_id must be a valid `public.profiles.id` — the FK chain enforces
    `auth.users.id`. Phase 2 Slice 2b removed the dev-user fallback; the
    caller must thread an authed user_id through (CLI scripts read
    ROVA_USER_ID env, app routes derive from the SSR Supabase session).

    thread_id (Slice 2f) — optional. When supplied, written to
    agent_runs.thread_id (text column). The chat-message API route's
    HITL handler keys the awaiting_human-run lookup off this column —
    it MUST stay populated for HITL re-dispatch attribution to work.
    Do not change the column or remove this kwarg without updating
    app/src/app/api/chat/[thread_id]/message/route.ts:handleHitlResponse.
    """
    run_id = str(uuid.uuid4())
    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO public.agent_runs (
              id, user_id, goal_type, goal, status, product_surface,
              thread_id
            ) VALUES (
              $1::uuid, $2::uuid, 'user_defined', $3, 'running', $4,
              $5
            )
            """,
            run_id,
            user_id,
            goal[:8000],
            product.slug,
            thread_id,
        )
    logger.info(
        "system.run.opened",
        run_id=run_id,
        product=product.slug,
        user_id=user_id,
        thread_id=thread_id,
    )
    return run_id


async def close_run(
    run_id: str,
    *,
    status: RunStatus,
    error: str | None = None,
) -> None:
    """
    Mark a run terminal. status must be 'done', 'failed', or 'cancelled'.
    """
    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE public.agent_runs
               SET status = $2::agent_run_status,
                   finished_at = now(),
                   error_message = $3,
                   updated_at = now()
             WHERE id = $1::uuid
            """,
            run_id,
            status,
            error,
        )
    logger.info(
        "system.run.closed",
        run_id=run_id,
        status=status,
        error=error,
    )
