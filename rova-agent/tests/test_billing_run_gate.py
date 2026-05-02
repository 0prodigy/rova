"""
Tests for system.billing.RunGate — Phase 2 Slice 2g-billing / commit 4.

Real-DB tests are out of scope here (cloud-Supabase RLS plumbing is
exercised in tests/test_rls_isolation.py). These unit tests stub out
the asyncpg pool with the same in-memory fake pattern used by
test_system_ui.py — pattern-match SQL substrings, return canned rows,
assert on the dataclass result.

Covers:
- Free user, 0 runs in current month → allow.
- Free user, 1 run in current month → deny `plan_cap_exceeded`, run_cap=1.
- No subscription row → Free behavior (allow at 0).
- Subscription status='expired' → fallback Free behavior.
- Subscription status='paused' → deny `subscription_paused`.
- Subscription status='past_due' → deny `subscription_paused` (same dunning).
- Pro Monthly active, 5 runs this month → allow (cap 30).
- Pro Monthly active, 30 runs this month → deny.
- Weekly active, 20 runs in trailing 7 days at cap → deny.
- Enterprise (run_cap=NULL) → allow regardless of count.
- Subscription with NULL plan_id → Free fallback.
"""

from __future__ import annotations

import datetime as _dt
import uuid
from contextlib import asynccontextmanager
from typing import Any

import pytest

from system import billing as system_billing
from system.billing import GateAllow, GateDeny, RunGate, _period_start_for_interval


# ── Fake pool ──────────────────────────────────────────────────────────────


class _FakePool:
    """In-memory fake for asyncpg.Pool tracking the two SELECTs RunGate runs."""

    def __init__(
        self,
        *,
        sub_row: dict[str, Any] | None,
        free_plan_row: dict[str, Any] | None,
        run_count: int,
    ) -> None:
        self.sub_row = sub_row
        self.free_plan_row = free_plan_row
        self.run_count = run_count
        # Capture the args RunGate passed to the count query so tests can
        # assert on the (user, product, period_start) tuple.
        self.count_args: tuple[Any, ...] | None = None

    def acquire(self):
        return _FakeAcquireCM(self)


class _FakeAcquireCM:
    def __init__(self, pool: _FakePool) -> None:
        self.pool = pool

    async def __aenter__(self) -> "_FakeConnection":
        return _FakeConnection(self.pool)

    async def __aexit__(self, *_exc) -> None:
        return None


class _FakeConnection:
    def __init__(self, pool: _FakePool) -> None:
        self.pool = pool

    async def fetchrow(self, sql: str, *args):
        norm = " ".join(sql.split())
        if "FROM public.subscriptions s" in norm:
            return self.pool.sub_row
        if "FROM public.plans" in norm and "slug = 'free'" in norm:
            return self.pool.free_plan_row
        raise NotImplementedError(f"fake fetchrow: {norm[:120]}")

    async def fetchval(self, sql: str, *args):
        norm = " ".join(sql.split())
        if "FROM public.agent_runs" in norm:
            self.pool.count_args = args
            return self.pool.run_count
        raise NotImplementedError(f"fake fetchval: {norm[:120]}")


# ── Test helpers ───────────────────────────────────────────────────────────


def _patch_pool(monkeypatch, pool: _FakePool) -> None:
    async def _get_pool():
        return pool

    monkeypatch.setattr(system_billing, "get_pool", _get_pool)


FREE_PLAN_ROW = {"slug": "free", "interval": "free", "run_cap_per_month": 1}
PRO_MONTHLY_PLAN_ROW = {
    "slug": "pro_monthly",
    "interval": "monthly",
    "run_cap_per_month": 30,
}
WEEKLY_PLAN_ROW = {"slug": "weekly", "interval": "weekly", "run_cap_per_month": 20}
ENTERPRISE_PLAN_ROW = {
    "slug": "enterprise",
    "interval": "annual",
    "run_cap_per_month": None,
}


def _sub_row(*, status: str, plan: dict[str, Any] | None) -> dict[str, Any]:
    """Build a fake (subscriptions LEFT JOIN plans) row."""
    if plan is None:
        return {
            "sub_status": status,
            "sub_plan_id": None,
            "plan_slug": None,
            "plan_interval": None,
            "plan_run_cap": None,
        }
    return {
        "sub_status": status,
        "sub_plan_id": str(uuid.uuid4()),
        "plan_slug": plan["slug"],
        "plan_interval": plan["interval"],
        "plan_run_cap": plan["run_cap_per_month"],
    }


# ── Tests ──────────────────────────────────────────────────────────────────


@pytest.fixture
def user_id() -> str:
    return str(uuid.uuid4())


async def test_free_user_zero_runs_allows(monkeypatch, user_id):
    pool = _FakePool(sub_row=None, free_plan_row=FREE_PLAN_ROW, run_count=0)
    _patch_pool(monkeypatch, pool)

    result = await RunGate.check(user_id=user_id, product="seo-auditor")

    assert isinstance(result, GateAllow)
    assert result.plan_slug == "free"
    assert result.runs_used == 0
    assert result.run_cap == 1
    # period_start is start-of-month UTC (Free interval='free' maps there).
    now = _dt.datetime.now(_dt.timezone.utc)
    expected = _dt.datetime(now.year, now.month, 1, tzinfo=_dt.timezone.utc)
    assert result.period_start == expected.isoformat()
    # Verify the count query was scoped to this product surface.
    assert pool.count_args is not None
    assert pool.count_args[0] == user_id
    assert pool.count_args[1] == "seo-auditor"


async def test_free_user_at_cap_denies(monkeypatch, user_id):
    pool = _FakePool(sub_row=None, free_plan_row=FREE_PLAN_ROW, run_count=1)
    _patch_pool(monkeypatch, pool)

    result = await RunGate.check(user_id=user_id, product="seo-auditor")

    assert isinstance(result, GateDeny)
    assert result.reason == "plan_cap_exceeded"
    assert result.plan_slug == "free"
    assert result.runs_used == 1
    assert result.run_cap == 1


async def test_no_subscription_row_falls_back_to_free(monkeypatch, user_id):
    pool = _FakePool(sub_row=None, free_plan_row=FREE_PLAN_ROW, run_count=0)
    _patch_pool(monkeypatch, pool)

    result = await RunGate.check(user_id=user_id, product="seo-auditor")

    assert isinstance(result, GateAllow)
    assert result.plan_slug == "free"


async def test_expired_subscription_falls_back_to_free(monkeypatch, user_id):
    pool = _FakePool(
        sub_row=_sub_row(status="expired", plan=PRO_MONTHLY_PLAN_ROW),
        free_plan_row=FREE_PLAN_ROW,
        run_count=0,
    )
    _patch_pool(monkeypatch, pool)

    result = await RunGate.check(user_id=user_id, product="seo-auditor")

    assert isinstance(result, GateAllow)
    assert result.plan_slug == "free"
    assert result.run_cap == 1


async def test_halted_subscription_falls_back_to_free(monkeypatch, user_id):
    pool = _FakePool(
        sub_row=_sub_row(status="halted", plan=PRO_MONTHLY_PLAN_ROW),
        free_plan_row=FREE_PLAN_ROW,
        run_count=2,  # already over the Free cap
    )
    _patch_pool(monkeypatch, pool)

    result = await RunGate.check(user_id=user_id, product="seo-auditor")

    assert isinstance(result, GateDeny)
    assert result.reason == "plan_cap_exceeded"
    assert result.plan_slug == "free"
    assert result.run_cap == 1


async def test_paused_subscription_denies(monkeypatch, user_id):
    pool = _FakePool(
        sub_row=_sub_row(status="paused", plan=PRO_MONTHLY_PLAN_ROW),
        free_plan_row=FREE_PLAN_ROW,
        run_count=0,
    )
    _patch_pool(monkeypatch, pool)

    result = await RunGate.check(user_id=user_id, product="seo-auditor")

    assert isinstance(result, GateDeny)
    assert result.reason == "subscription_paused"


async def test_past_due_subscription_denies(monkeypatch, user_id):
    """past_due means dunning mid-flight; gate behaves like paused."""
    pool = _FakePool(
        sub_row=_sub_row(status="past_due", plan=PRO_MONTHLY_PLAN_ROW),
        free_plan_row=FREE_PLAN_ROW,
        run_count=0,
    )
    _patch_pool(monkeypatch, pool)

    result = await RunGate.check(user_id=user_id, product="seo-auditor")

    assert isinstance(result, GateDeny)
    assert result.reason == "subscription_paused"


async def test_pro_monthly_active_under_cap_allows(monkeypatch, user_id):
    pool = _FakePool(
        sub_row=_sub_row(status="active", plan=PRO_MONTHLY_PLAN_ROW),
        free_plan_row=FREE_PLAN_ROW,
        run_count=5,
    )
    _patch_pool(monkeypatch, pool)

    result = await RunGate.check(user_id=user_id, product="seo-auditor")

    assert isinstance(result, GateAllow)
    assert result.plan_slug == "pro_monthly"
    assert result.runs_used == 5
    assert result.run_cap == 30


async def test_pro_monthly_active_at_cap_denies(monkeypatch, user_id):
    pool = _FakePool(
        sub_row=_sub_row(status="active", plan=PRO_MONTHLY_PLAN_ROW),
        free_plan_row=FREE_PLAN_ROW,
        run_count=30,
    )
    _patch_pool(monkeypatch, pool)

    result = await RunGate.check(user_id=user_id, product="seo-auditor")

    assert isinstance(result, GateDeny)
    assert result.reason == "plan_cap_exceeded"
    assert result.plan_slug == "pro_monthly"
    assert result.run_cap == 30
    # Period boundary is start-of-month for monthly interval.
    now = _dt.datetime.now(_dt.timezone.utc)
    expected = _dt.datetime(now.year, now.month, 1, tzinfo=_dt.timezone.utc)
    assert result.period_start == expected.isoformat()


async def test_weekly_active_at_cap_denies(monkeypatch, user_id):
    pool = _FakePool(
        sub_row=_sub_row(status="authenticated", plan=WEEKLY_PLAN_ROW),
        free_plan_row=FREE_PLAN_ROW,
        run_count=20,
    )
    _patch_pool(monkeypatch, pool)

    result = await RunGate.check(user_id=user_id, product="seo-auditor")

    assert isinstance(result, GateDeny)
    assert result.reason == "plan_cap_exceeded"
    assert result.plan_slug == "weekly"
    assert result.run_cap == 20
    # Period boundary for weekly: trailing 7 days. Confirm the count
    # query was passed a period_start within the last 7 days +/- a small
    # margin (run wall-clock timing tolerance).
    assert pool.count_args is not None
    period_arg = pool.count_args[2]
    delta = _dt.datetime.now(_dt.timezone.utc) - period_arg
    assert _dt.timedelta(days=6, hours=23) < delta < _dt.timedelta(days=7, hours=1)


async def test_enterprise_null_cap_always_allows(monkeypatch, user_id):
    pool = _FakePool(
        sub_row=_sub_row(status="active", plan=ENTERPRISE_PLAN_ROW),
        free_plan_row=FREE_PLAN_ROW,
        run_count=99999,  # absurd; should still allow
    )
    _patch_pool(monkeypatch, pool)

    result = await RunGate.check(user_id=user_id, product="seo-auditor")

    assert isinstance(result, GateAllow)
    assert result.plan_slug == "enterprise"
    assert result.run_cap is None
    # Enterprise short-circuits before the count query — runs_used reported
    # as 0 by contract (we skip the count for unlimited plans).
    assert result.runs_used == 0


async def test_subscription_with_null_plan_falls_back_to_free(monkeypatch, user_id):
    """plan_id NULL on an otherwise-active row → Free fallback."""
    pool = _FakePool(
        sub_row=_sub_row(status="active", plan=None),
        free_plan_row=FREE_PLAN_ROW,
        run_count=0,
    )
    _patch_pool(monkeypatch, pool)

    result = await RunGate.check(user_id=user_id, product="seo-auditor")

    assert isinstance(result, GateAllow)
    assert result.plan_slug == "free"
    assert result.run_cap == 1


# ── period boundary helper ─────────────────────────────────────────────────


def test_period_start_for_interval_weekly():
    now = _dt.datetime(2026, 5, 15, 12, 0, 0, tzinfo=_dt.timezone.utc)
    out = _period_start_for_interval("weekly", now)
    assert out == _dt.datetime(2026, 5, 8, 12, 0, 0, tzinfo=_dt.timezone.utc)


def test_period_start_for_interval_monthly():
    now = _dt.datetime(2026, 5, 15, 12, 0, 0, tzinfo=_dt.timezone.utc)
    out = _period_start_for_interval("monthly", now)
    assert out == _dt.datetime(2026, 5, 1, 0, 0, 0, tzinfo=_dt.timezone.utc)


def test_period_start_for_interval_annual():
    now = _dt.datetime(2026, 5, 15, 12, 0, 0, tzinfo=_dt.timezone.utc)
    out = _period_start_for_interval("annual", now)
    assert out == _dt.datetime(2026, 1, 1, 0, 0, 0, tzinfo=_dt.timezone.utc)


def test_period_start_for_interval_free_is_monthly():
    now = _dt.datetime(2026, 5, 15, 12, 0, 0, tzinfo=_dt.timezone.utc)
    out = _period_start_for_interval("free", now)
    assert out == _dt.datetime(2026, 5, 1, 0, 0, 0, tzinfo=_dt.timezone.utc)
