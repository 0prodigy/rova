"""
Shared types for the guardrail chain (brief 28).
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class Verdict:
    """
    Result of a single guardrail check (toxicity or brand-safety).

    ok        — True if the content passed the guardrail.
    score     — Aggregate risk score [0.0, 1.0]. Higher = more risky.
    flags     — Category-level flags that triggered a block or warning.
    suggestion — Optional one-line advice for the re-draft prompt.
    """

    ok: bool
    score: float = 0.0
    flags: list[str] = field(default_factory=list)
    suggestion: str | None = None

    # ── Convenience ──────────────────────────────────────────────────────────

    @classmethod
    def pass_clean(cls) -> "Verdict":
        return cls(ok=True, score=0.0, flags=[], suggestion=None)

    @classmethod
    def block(cls, score: float, flags: list[str], suggestion: str | None = None) -> "Verdict":
        return cls(ok=False, score=score, flags=flags, suggestion=suggestion)

    @property
    def violation(self) -> str | None:
        """Single-string summary of all flags (used by goal_loop compatibility shim)."""
        return ", ".join(self.flags) if self.flags else None
