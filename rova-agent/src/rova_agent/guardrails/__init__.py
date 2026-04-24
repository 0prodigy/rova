"""
Guardrails package (brief 28 — real implementation).

Public API:
    guard_output(text, context=None) -> GuardResult
        Compat wrapper used by goal_loop.py and tools.guardrail_check.
        Delegates to chain.run().

    run(text, user_id, subject, action_type, *, run_id=None) -> Verdict
        Full-fidelity entry point with all context.

    Verdict, GuardrailRunPaused — re-exported for type checking.
"""

from __future__ import annotations

from rova_agent.guardrails.chain import GuardrailRunPaused, run
from rova_agent.guardrails.types import Verdict

__all__ = ["guard_output", "run", "Verdict", "GuardrailRunPaused"]


# ── Compatibility shim ────────────────────────────────────────────────────────
# goal_loop.py calls:  guard_output(text, context={"run_id": ..., "goal": ...})
# tools/types.py uses: GuardrailVerdict(passed, violation, score, sanitized_text)
#
# We bridge those interfaces here so existing callers need no changes.


class GuardResult:
    """
    goal_loop.py-compatible result object.

    Attributes mirror the old stub contract:
        passed   bool
        violation str | None
    """

    __slots__ = ("passed", "violation", "score", "sanitized_text")

    def __init__(self, verdict: Verdict) -> None:
        self.passed: bool = verdict.ok
        self.violation: str | None = verdict.violation
        self.score: float = verdict.score
        self.sanitized_text: str | None = None  # Brief 28 does not rewrite content


def guard_output(text: str, context: dict | None = None) -> GuardResult:
    """
    Compat entry point for goal_loop.py and brief 22 tools.

    context (optional):
        run_id   — agent run UUID (for per-run violation counter)
        goal     — goal slug (logged but not evaluated)
        user_id  — overrides auto-detection if provided
    """
    ctx = context or {}
    run_id: str | None = ctx.get("run_id")
    user_id: str = ctx.get("user_id") or "system"
    goal: str = ctx.get("goal") or "unknown"
    action_type: str = ctx.get("action_type") or goal

    verdict = run(
        text=text,
        user_id=user_id,
        subject=goal,
        action_type=action_type,
        run_id=run_id,
    )
    return GuardResult(verdict)
