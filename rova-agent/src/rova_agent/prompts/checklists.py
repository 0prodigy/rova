"""Preflight prerequisite checklists for each goal.

These mirror the checklist bullets in the prompt library files so that code and
prompts stay in sync. Validate here programmatically; prompts enforce in-context.

Usage::

    from rova_agent.prompts.checklists import F07_PREFLIGHT, ChecklistItem, run_preflight

    result = run_preflight(F07_PREFLIGHT, context)
    if not result.passed:
        raise PreflightError(result.failures)
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable


@dataclass
class ChecklistItem:
    """A single preflight check."""

    name: str
    description: str
    check: Callable[[dict[str, Any]], bool]
    blocking: bool = True  # If True, failure halts execution


@dataclass
class PreflightResult:
    passed: bool
    failures: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def run_preflight(items: list[ChecklistItem], ctx: dict[str, Any]) -> PreflightResult:
    """Run all checklist items against context dict.

    Args:
        items: List of ChecklistItem to evaluate.
        ctx: Runtime context (account_handle, rate_budget, etc.).

    Returns:
        PreflightResult with pass/fail and lists of failures/warnings.
    """
    failures: list[str] = []
    warnings: list[str] = []
    for item in items:
        try:
            ok = item.check(ctx)
        except Exception as exc:  # noqa: BLE001
            ok = False
            warnings.append(f"{item.name}: check raised {exc}")
        if not ok:
            if item.blocking:
                failures.append(item.name)
            else:
                warnings.append(item.name)
    return PreflightResult(passed=len(failures) == 0, failures=failures, warnings=warnings)


# ---------------------------------------------------------------------------
# F-07 LinkedIn Interview — preflight items
# ---------------------------------------------------------------------------

F07_PREFLIGHT: list[ChecklistItem] = [
    ChecklistItem(
        name="linkedin_connected",
        description="LinkedIn account connected (account_handle non-empty).",
        check=lambda ctx: bool(ctx.get("account_handle")),
    ),
    ChecklistItem(
        name="brand_configured",
        description="Brand voice configured (user_brand_voice non-empty).",
        check=lambda ctx: bool(ctx.get("user_brand_voice")),
    ),
    ChecklistItem(
        name="rate_budget_available",
        description="Connection/DM rate budget > 0 for this week.",
        check=lambda ctx: int(ctx.get("rate_budget_connections", 0)) > 0
        or int(ctx.get("rate_budget_dms", 0)) > 0,
    ),
    ChecklistItem(
        name="cost_budget_available",
        description="USD cost budget > 0 for this tick.",
        check=lambda ctx: float(ctx.get("cost_budget_usd", 0)) > 0,
    ),
    ChecklistItem(
        name="previous_outcomes_ingested",
        description="Previous outcomes dict present (acceptance_rate, reply_rate, idontknow_count).",
        check=lambda ctx: isinstance(ctx.get("previous_outcomes"), dict),
    ),
    ChecklistItem(
        name="idontknow_count_safe",
        description="'I don't know this person' report count below restriction threshold (< 3).",
        check=lambda ctx: int(
            (ctx.get("previous_outcomes") or {}).get("idontknow_count", 0)
        ) < 3,
        blocking=True,
    ),
    ChecklistItem(
        name="acceptance_rate_safe",
        description="Connection acceptance rate ≥ 30% (or no history yet).",
        check=lambda ctx: float(
            (ctx.get("previous_outcomes") or {}).get("acceptance_rate_pct", 100)
        ) >= 30.0,
        blocking=False,  # Warning only — agent can still run with reduced volume
    ),
]

# ---------------------------------------------------------------------------
# F-08 Instagram Collab — placeholder (deferred)
# ---------------------------------------------------------------------------

F08_PREFLIGHT: list[ChecklistItem] = [
    ChecklistItem(
        name="f08_deferred",
        description="F-08 is not yet active. Block execution.",
        check=lambda _ctx: False,
        blocking=True,
    ),
]
