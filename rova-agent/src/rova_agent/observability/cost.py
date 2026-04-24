"""
Cost-tracking middleware and meter.

Every LLM call records tokens + USD estimate to the `usage_events` table via asyncpg.
Schema matches brief 10 / 12-data-model.md:

    usage_events (
        id            uuid primary key default gen_random_uuid(),
        user_id       uuid not null,
        run_id        uuid,
        model         text not null,
        provider      text not null,
        category      text not null,  -- 'llm' | 'embedding' | 'tool'
        prompt_tokens int  not null default 0,
        completion_tokens int not null default 0,
        total_tokens  int  not null default 0,
        cost_usd      numeric(10,6) not null default 0,
        otel_trace_id text,
        langfuse_trace_id text,
        created_at    timestamptz default now()
    )

When the DB table does not exist yet (brief 10 not yet run), inserts are silently
skipped and the cost is still logged via structlog.
"""

from __future__ import annotations

import asyncio
import time
import uuid
from decimal import Decimal
from typing import Any

import structlog

logger = structlog.get_logger(__name__)

# ── USD cost per 1k tokens (Gemini 2.0 Flash, April 2026 pricing) ─────────
# Source: https://ai.google.dev/pricing
_COST_PER_1K: dict[str, dict[str, float]] = {
    "gemini-2.0-flash": {"prompt": 0.000075, "completion": 0.0003},
    "gemini-2.0-flash-thinking": {"prompt": 0.000075, "completion": 0.0003},
    "gemini-1.5-pro": {"prompt": 0.00125, "completion": 0.005},
    "gpt-4o": {"prompt": 0.0025, "completion": 0.01},
    "gpt-4o-mini": {"prompt": 0.00015, "completion": 0.0006},
    "claude-3-5-sonnet": {"prompt": 0.003, "completion": 0.015},
}
_DEFAULT_COST = {"prompt": 0.001, "completion": 0.003}  # conservative fallback


def estimate_cost_usd(
    model: str,
    prompt_tokens: int,
    completion_tokens: int,
) -> float:
    """Return a USD cost estimate for a model call."""
    rates = _COST_PER_1K.get(model.lower(), _DEFAULT_COST)
    cost = (prompt_tokens / 1000) * rates["prompt"] + (completion_tokens / 1000) * rates["completion"]
    return round(cost, 6)


async def record_usage(
    *,
    user_id: str,
    model: str,
    provider: str,
    prompt_tokens: int,
    completion_tokens: int,
    category: str = "llm",
    run_id: str | None = None,
    otel_trace_id: str | None = None,
    langfuse_trace_id: str | None = None,
    pool: Any = None,  # asyncpg Pool; optional — skips DB write if None
) -> float:
    """
    Record one LLM usage event.

    Returns the estimated USD cost (also written to DB).
    Silently skips DB write if pool is None or the table doesn't exist yet.
    """
    total_tokens = prompt_tokens + completion_tokens
    cost_usd = estimate_cost_usd(model, prompt_tokens, completion_tokens)

    logger.info(
        "cost.usage",
        user_id=user_id,
        model=model,
        provider=provider,
        category=category,
        prompt_tokens=prompt_tokens,
        completion_tokens=completion_tokens,
        cost_usd=cost_usd,
        run_id=run_id,
    )

    if pool is None:
        return cost_usd

    try:
        async with pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO usage_events (
                    id, user_id, run_id, model, provider, category,
                    prompt_tokens, completion_tokens, total_tokens, cost_usd,
                    otel_trace_id, langfuse_trace_id
                ) VALUES (
                    $1, $2, $3, $4, $5, $6,
                    $7, $8, $9, $10,
                    $11, $12
                )
                """,
                str(uuid.uuid4()),
                user_id,
                run_id,
                model,
                provider,
                category,
                prompt_tokens,
                completion_tokens,
                total_tokens,
                Decimal(str(cost_usd)),
                otel_trace_id,
                langfuse_trace_id,
            )
    except Exception as exc:
        # Table might not exist yet; log and continue — never crash on cost tracking
        logger.warning("cost.db_write_failed", error=str(exc))

    return cost_usd


class CostBudgetExceeded(Exception):
    """Raised when a run exceeds its USD cost cap."""

    def __init__(self, spent: float, cap: float) -> None:
        self.spent = spent
        self.cap = cap
        super().__init__(f"Run cost cap exceeded: ${spent:.4f} > ${cap:.4f}")


class RunCostMeter:
    """
    Per-run cost accumulator.

    Usage:
        meter = RunCostMeter(cap_usd=1.00)
        await meter.charge(user_id="...", model="gemini-2.0-flash",
                           prompt_tokens=500, completion_tokens=200, pool=pool)
    """

    def __init__(self, cap_usd: float = 1.00) -> None:
        self._cap = cap_usd
        self._spent: float = 0.0

    @property
    def spent(self) -> float:
        return self._spent

    @property
    def remaining(self) -> float:
        return max(0.0, self._cap - self._spent)

    async def charge(
        self,
        *,
        user_id: str,
        model: str,
        provider: str = "google",
        prompt_tokens: int,
        completion_tokens: int,
        category: str = "llm",
        run_id: str | None = None,
        otel_trace_id: str | None = None,
        langfuse_trace_id: str | None = None,
        pool: Any = None,
    ) -> float:
        """Record usage and raise CostBudgetExceeded if cap is breached."""
        est = estimate_cost_usd(model, prompt_tokens, completion_tokens)
        if self._spent + est > self._cap:
            raise CostBudgetExceeded(spent=self._spent + est, cap=self._cap)

        cost = await record_usage(
            user_id=user_id,
            model=model,
            provider=provider,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            category=category,
            run_id=run_id,
            otel_trace_id=otel_trace_id,
            langfuse_trace_id=langfuse_trace_id,
            pool=pool,
        )
        self._spent += cost
        return cost
