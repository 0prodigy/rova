"""
system/billing.py — RunGate plan-cap middleware (Phase 2 Slice 2g-billing / commit 4).

Engine primitive. Canonical Python implementation of "may this user start
another run of this product right now?" Resolves the user's subscription,
maps the plan's billing interval to a period window, counts agent_runs
already opened in that window for the (user, product) tuple, compares
against the plan's `run_cap_per_month`. NULL cap means unlimited.

PARITY CONTRACT — keep in lockstep with `app/src/lib/run-gate.ts`
─────────────────────────────────────────────────────────────────
The Next.js request path (`/api/audits/run`) calls `checkRunGate(...)`
from `app/src/lib/run-gate.ts`. That TS function MUST mirror the four
locked semantics below. If you change one here, change both.

  1. Subscription resolution.
     SELECT subscriptions row by user_id (UNIQUE per migration 005 — at
     most one). Behavior by status:
       - row missing  →  Free fallback (synthesize)
       - status ∈ {expired, halted, cancelled} → Free fallback
       - status = paused   → deny `subscription_paused`
       - status = past_due → deny `subscription_paused` (dunning mid-flight)
       - status ∈ {active, authenticated} → use joined plan
     If joined plans.plan_id IS NULL (subscription created without a
     plan, or plan deleted) → treat as Free fallback.

  2. Period boundary mapping (off plans.interval, NOT plans.slug):
       - interval = 'weekly' → trailing 7 days from now
       - interval = 'monthly' → start of current calendar month UTC
       - interval = 'annual'  → start of current calendar year UTC
       - interval = 'free'    → start of current calendar month UTC
                                (Free tier is monthly-window with cap=1)

  3. Run count source = `agent_runs`, NOT `usage_events` (Decision 3).
     SQL: count(*) FROM agent_runs WHERE user_id = $1
            AND product_surface = $2 AND created_at >= $3.
     `product_surface` is the column populated by system.run.open_run.

  4. Cap comparison: count >= run_cap_per_month → deny `plan_cap_exceeded`.
     run_cap_per_month IS NULL (Enterprise) → always allow.

The Free fallback synthesizes the Free plan by looking up plans WHERE
slug='free' so we never return a hardcoded cap from app code; if seed
data shifts, both sides see the new value automatically.
"""

from __future__ import annotations

import datetime as _dt
from dataclasses import dataclass
from typing import Literal, Union

import structlog

from system.db import get_pool

__all__ = ["RunGate", "GateAllow", "GateDeny", "GateResult"]

logger = structlog.get_logger(__name__)


@dataclass(frozen=True)
class GateAllow:
    plan_slug: str
    runs_used: int
    run_cap: int | None  # None = unlimited (Enterprise)
    period_start: str  # ISO timestamptz; informational


@dataclass(frozen=True)
class GateDeny:
    reason: Literal[
        "plan_cap_exceeded",
        "subscription_paused",
        "no_active_plan_for_paid_product",
    ]
    plan_slug: str
    runs_used: int
    run_cap: int | None
    period_start: str  # ISO timestamptz


GateResult = Union[GateAllow, GateDeny]


def _period_start_for_interval(interval: str, now: _dt.datetime) -> _dt.datetime:
    """
    Map plans.interval → window-start used by the agent_runs count query.

    Returned timestamp is timezone-aware (UTC). See parity contract item 2
    in the module docstring; mirror this exactly in
    app/src/lib/run-gate.ts:periodStartForInterval.
    """
    now_utc = now.astimezone(_dt.timezone.utc)
    if interval == "weekly":
        return now_utc - _dt.timedelta(days=7)
    if interval == "annual":
        return _dt.datetime(now_utc.year, 1, 1, tzinfo=_dt.timezone.utc)
    # 'monthly' and 'free' both use start-of-month UTC.
    # Anything unrecognised falls into the same conservative bucket so a
    # bad interval value can't blow the gate open.
    return _dt.datetime(
        now_utc.year, now_utc.month, 1, tzinfo=_dt.timezone.utc
    )


class RunGate:
    """
    Plan-cap middleware. Async. Use as:

        result = await RunGate.check(user_id="...", product="seo-auditor")
        if isinstance(result, GateDeny):
            return 402(result)
        ... dispatch run ...
    """

    @classmethod
    async def check(cls, *, user_id: str, product: str) -> GateResult:
        pool = await get_pool()
        async with pool.acquire() as conn:
            # ── 1. Subscription resolution ──────────────────────────────
            # LEFT JOIN plans so we get the joined fields in one round-trip.
            # Don't pull feature_flags (jsonb codec hassle in asyncpg) —
            # we don't need it for gating.
            sub_row = await conn.fetchrow(
                """
                SELECT
                  s.status            AS sub_status,
                  s.plan_id           AS sub_plan_id,
                  p.slug              AS plan_slug,
                  p.interval          AS plan_interval,
                  p.run_cap_per_month AS plan_run_cap
                FROM public.subscriptions s
                LEFT JOIN public.plans p ON p.id = s.plan_id
                WHERE s.user_id = $1::uuid
                LIMIT 1
                """,
                user_id,
            )

            paused_statuses = {"paused", "past_due"}
            free_fallback_statuses = {"expired", "halted", "cancelled"}

            use_free_fallback = False
            if sub_row is None:
                use_free_fallback = True
            else:
                status = sub_row["sub_status"]
                if status in paused_statuses:
                    # Need the period_start + plan_slug for the deny
                    # payload — but if there's no plan attached we still
                    # want a meaningful slug. Resolve Free as the slug
                    # and use start-of-month for the period; the deny
                    # reason is what matters.
                    plan_slug, _interval, run_cap, period_start = (
                        await cls._resolve_free(conn)
                    )
                    runs_used = await cls._count_runs(
                        conn, user_id, product, period_start
                    )
                    return GateDeny(
                        reason="subscription_paused",
                        plan_slug=plan_slug,
                        runs_used=runs_used,
                        run_cap=run_cap,
                        period_start=period_start.isoformat(),
                    )
                if status in free_fallback_statuses:
                    use_free_fallback = True
                elif sub_row["sub_plan_id"] is None:
                    # Active row but no plan attached → treat as Free.
                    use_free_fallback = True
                # else: active|authenticated with a plan → use it.

            if use_free_fallback:
                plan_slug, plan_interval, run_cap, period_start = (
                    await cls._resolve_free(conn)
                )
            else:
                plan_slug = sub_row["plan_slug"]
                plan_interval = sub_row["plan_interval"]
                run_cap = sub_row["plan_run_cap"]
                period_start = _period_start_for_interval(
                    plan_interval, _dt.datetime.now(_dt.timezone.utc)
                )

            # ── 2. Enterprise / NULL cap → unlimited ─────────────────────
            if run_cap is None:
                # Still report runs_used=0 to keep the dataclass schema
                # uniform; we don't need the count for the decision.
                return GateAllow(
                    plan_slug=plan_slug,
                    runs_used=0,
                    run_cap=None,
                    period_start=period_start.isoformat(),
                )

            # ── 3. Count + compare ───────────────────────────────────────
            runs_used = await cls._count_runs(
                conn, user_id, product, period_start
            )
            if runs_used >= run_cap:
                logger.info(
                    "system.billing.gate_deny_cap",
                    user_id=user_id,
                    product=product,
                    plan_slug=plan_slug,
                    runs_used=runs_used,
                    run_cap=run_cap,
                )
                return GateDeny(
                    reason="plan_cap_exceeded",
                    plan_slug=plan_slug,
                    runs_used=runs_used,
                    run_cap=run_cap,
                    period_start=period_start.isoformat(),
                )

            return GateAllow(
                plan_slug=plan_slug,
                runs_used=runs_used,
                run_cap=run_cap,
                period_start=period_start.isoformat(),
            )

    # ── helpers ─────────────────────────────────────────────────────────────

    @classmethod
    async def _resolve_free(
        cls, conn
    ) -> tuple[str, str, int | None, _dt.datetime]:
        """
        Look up the seeded Free plan. Returns (slug, interval, run_cap,
        period_start). If no Free row exists (migration 010 not applied),
        synthesize an in-memory fallback so we don't blow up — log loud.
        """
        row = await conn.fetchrow(
            """
            SELECT slug, interval, run_cap_per_month
              FROM public.plans
             WHERE slug = 'free'
             LIMIT 1
            """
        )
        now = _dt.datetime.now(_dt.timezone.utc)
        if row is None:
            logger.warning(
                "system.billing.free_plan_missing",
                hint="migration 010 may not be applied; falling back to cap=1/month",
            )
            return ("free", "free", 1, _period_start_for_interval("free", now))
        return (
            row["slug"],
            row["interval"],
            row["run_cap_per_month"],
            _period_start_for_interval(row["interval"], now),
        )

    @classmethod
    async def _count_runs(
        cls,
        conn,
        user_id: str,
        product: str,
        period_start: _dt.datetime,
    ) -> int:
        """
        Decision 3 (orchestrator-ratified): count via agent_runs, NOT
        usage_events. The product is matched against
        agent_runs.product_surface — the column populated by
        system.run.open_run from `Product.slug`.
        """
        n = await conn.fetchval(
            """
            SELECT count(*)::int
              FROM public.agent_runs
             WHERE user_id = $1::uuid
               AND product_surface = $2
               AND created_at >= $3
            """,
            user_id,
            product,
            period_start,
        )
        return int(n or 0)
