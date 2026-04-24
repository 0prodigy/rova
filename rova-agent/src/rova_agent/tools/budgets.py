"""
Tools: cost_budget_check, rate_limit_check

cost_budget_check: Reads usage_events for the current billing period and
  compares total spend to the tier-level USD cap from PRICING_TIERS.

rate_limit_check: Reads platform_adapter_state and applies safe-cadence
  rules from the LinkedIn playbook (§1):
    - 20 connection requests / day (conservative, non-Sales Navigator)
    - 50 DMs / day
    - 20 meaningful engagements (like/comment) / day

Per PRINCIPLES.md: "every tool call is rate-limited, cost-budgeted,
and policy-checked."
"""

from __future__ import annotations

from datetime import datetime, timezone

import structlog

from rova_agent.tools.common import TOOL_HOOKS, assert_user_id
from rova_agent.tools.types import BudgetCheckResult, RateLimitCheckResult

try:
    from agno.tools import tool  # type: ignore[import-untyped]
except ImportError:
    def tool(**_kw):  # type: ignore[misc]
        def _decorator(fn):
            return fn
        return _decorator

logger = structlog.get_logger(__name__)

# ── Tier USD caps (per billing period) — from ADR decision-updates-2026-04-18 ──
# Launch: $19/mo, Growth: $39/mo, Scale: $79/mo
# Agent budget = 15% of tier price as a reasonable AI cost guard.
_TIER_AGENT_USD_CAP: dict[str, float] = {
    "launch": 2.85,   # 15% of $19
    "growth": 5.85,   # 15% of $39
    "scale":  11.85,  # 15% of $79
    "free":   0.10,   # legacy; no perpetual free per ADR
    # Legacy tiers (mapping)
    "starter": 2.00,
    "pro":     4.00,
    "business": 8.00,
}

# ── LinkedIn safe-cadence rules from playbook §1 ──────────────────────────
_LINKEDIN_DAILY_CAPS: dict[str, int] = {
    "connection_request": 20,   # conservative for non-Sales Navigator
    "dm":                 50,
    "comment":            20,
    "like":               30,
    "profile_view":       50,
    "follow":             20,
    "inmail":             5,    # Premium Career monthly limit / 30
}

# Wait seconds between actions (minimum gap)
_MIN_GAP_SECONDS: dict[str, int] = {
    "connection_request": 120,
    "dm":                 60,
    "comment":            180,
    "like":               30,
    "profile_view":       10,
}


# ── Tool 11: cost_budget_check ─────────────────────────────────────────────


@tool(
    name="cost_budget_check",
    description=(
        "Check whether a planned LLM or tool operation fits within the user's "
        "current billing-period cost budget. Returns allowed=True/False with "
        "remaining budget info."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def cost_budget_check(
    user_id: str,
    operation: str,
    estimate_usd: float,
) -> BudgetCheckResult:
    """Check remaining USD budget for the current billing period.

    Args:
        user_id: Rova user id (must match session user_id).
        operation: Human-readable operation name (for logging), e.g. 'draft_connection_note'.
        estimate_usd: Estimated cost of the operation in USD.

    Returns:
        BudgetCheckResult with allowed, remaining_usd, spent_usd, tier_cap_usd.
    """
    assert_user_id("cost_budget_check", user_id)

    from rova_agent.db import get_pool
    pool = await get_pool()

    async with pool.acquire() as conn:
        # Get user's subscription tier
        tier_row = await conn.fetchrow(
            "SELECT subscription_tier FROM profiles WHERE id = $1",
            user_id,
        )
        tier: str = (tier_row["subscription_tier"] if tier_row else "free") or "free"

        # Sum usage_events for current calendar month
        spent_row = await conn.fetchrow(
            """
            SELECT COALESCE(SUM(cost_usd), 0)::float AS total_spent
            FROM   usage_events
            WHERE  user_id = $1
              AND  created_at >= date_trunc('month', now())
            """,
            user_id,
        )
        spent_usd: float = float(spent_row["total_spent"]) if spent_row else 0.0

    cap_usd = _TIER_AGENT_USD_CAP.get(tier.lower(), 1.00)
    remaining = max(0.0, cap_usd - spent_usd)
    allowed = (spent_usd + estimate_usd) <= cap_usd

    reason: str | None = None
    if not allowed:
        reason = (
            f"Budget exceeded: spent ${spent_usd:.4f} + estimate ${estimate_usd:.4f} "
            f"> tier cap ${cap_usd:.4f} (tier={tier})"
        )

    logger.info(
        "cost_budget_check",
        user_id=user_id,
        operation=operation,
        estimate_usd=estimate_usd,
        spent_usd=spent_usd,
        cap_usd=cap_usd,
        allowed=allowed,
    )

    return BudgetCheckResult(
        allowed=allowed,
        remaining_usd=round(remaining, 6),
        spent_usd=round(spent_usd, 6),
        tier_cap_usd=cap_usd,
        reason_if_blocked=reason,
    )


# ── Tool 12: rate_limit_check ─────────────────────────────────────────────


@tool(
    name="rate_limit_check",
    description=(
        "Check whether a LinkedIn action is within safe daily cadence limits "
        "from the LinkedIn outreach playbook. Returns allowed=True/False with "
        "wait_seconds if rate-limited."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def rate_limit_check(
    user_id: str,
    platform: str,
    action: str,
) -> RateLimitCheckResult:
    """Check LinkedIn action rate limits before executing.

    Args:
        user_id: Rova user id (must match session user_id).
        platform: Platform identifier, e.g. 'linkedin'.
        action: Action type, e.g. 'connection_request', 'dm', 'comment', 'like'.

    Returns:
        RateLimitCheckResult with allowed, wait_seconds, daily_used, daily_cap.
    """
    assert_user_id("rate_limit_check", user_id)

    if platform.lower() != "linkedin":
        # Only LinkedIn has playbook-calibrated limits for now
        return RateLimitCheckResult(
            allowed=True,
            wait_seconds=0,
            daily_used=0,
            daily_cap=999,
            reason=f"No rate limit rules defined for platform={platform!r}",
        )

    daily_cap = _LINKEDIN_DAILY_CAPS.get(action, 50)

    from rova_agent.db import get_pool
    pool = await get_pool()

    async with pool.acquire() as conn:
        # Count today's actions from platform_adapter_state or agent_observations
        count_row = await conn.fetchrow(
            """
            SELECT COUNT(*)::int AS daily_count
            FROM   agent_observations
            WHERE  user_id  = $1
              AND  tool_name = $2
              AND  ok        = true
              AND  created_at >= date_trunc('day', now() AT TIME ZONE 'UTC')
            """,
            user_id,
            action,
        )
        daily_used: int = count_row["daily_count"] if count_row else 0

        # Check when last action was performed (for minimum gap)
        last_row = await conn.fetchrow(
            """
            SELECT created_at
            FROM   agent_observations
            WHERE  user_id  = $1
              AND  tool_name = $2
              AND  ok        = true
            ORDER  BY created_at DESC
            LIMIT  1
            """,
            user_id,
            action,
        )

    min_gap = _MIN_GAP_SECONDS.get(action, 0)
    wait_seconds = 0

    if last_row is not None and min_gap > 0:
        last_ts = last_row["created_at"]
        if last_ts.tzinfo is None:
            last_ts = last_ts.replace(tzinfo=timezone.utc)
        elapsed = (datetime.now(timezone.utc) - last_ts).total_seconds()
        if elapsed < min_gap:
            wait_seconds = int(min_gap - elapsed) + 1

    allowed = (daily_used < daily_cap) and (wait_seconds == 0)

    reason: str | None = None
    if daily_used >= daily_cap:
        reason = (
            f"LinkedIn daily cap reached for action={action!r}: "
            f"{daily_used}/{daily_cap} actions today"
        )
    elif wait_seconds > 0:
        reason = (
            f"Minimum gap not met for action={action!r}: "
            f"wait {wait_seconds}s before next action"
        )

    logger.info(
        "rate_limit_check",
        user_id=user_id,
        platform=platform,
        action=action,
        daily_used=daily_used,
        daily_cap=daily_cap,
        wait_seconds=wait_seconds,
        allowed=allowed,
    )

    return RateLimitCheckResult(
        allowed=allowed,
        wait_seconds=wait_seconds,
        daily_used=daily_used,
        daily_cap=daily_cap,
        reason=reason,
    )
