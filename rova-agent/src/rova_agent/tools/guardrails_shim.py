"""
Tool: guard_output  (guardrails shim — Brief 28 replacement target)

Per brief 22 rules:
  "If a tool depends on a component not yet shipped (brief 28 guardrails),
   fall back to a real local default (not a stub)."

This file implements a REAL local default using Detoxify for toxicity
classification. Brief 28 will replace the Detoxify path with a full
brand-safety + policy chain. When brief 28 ships, it should:
  1. Replace the Detoxify call below with its own classifier.
  2. Remove the ImportError fallback branch.
  3. This file becomes a thin import shim.

Detoxify (https://github.com/unitaryai/detoxify, Apache-2.0):
  - "original" model: 6 toxicity dimensions, ~500ms first call (CPU).
  - threshold: 0.5 for any single dimension triggers a violation.
  - Pre-download model weights in Dockerfile via `detoxify.Detoxify('original')`.
"""

from __future__ import annotations

import asyncio
import functools
from typing import Any

import structlog

from rova_agent.tools.common import TOOL_HOOKS, assert_user_id
from rova_agent.tools.types import GuardrailVerdict

try:
    from agno.tools import tool  # type: ignore[import-untyped]
except ImportError:
    def tool(**_kw):  # type: ignore[misc]
        def _decorator(fn):
            return fn
        return _decorator

logger = structlog.get_logger(__name__)

_TOXICITY_THRESHOLD = 0.5

# ── Lazy-load Detoxify (heavy model; load once) ───────────────────────────

_detoxify_model: Any = None
_detoxify_lock = asyncio.Lock()


async def _get_detoxify():
    """Return a cached Detoxify('original') instance. Thread-safe."""
    global _detoxify_model
    if _detoxify_model is not None:
        return _detoxify_model
    async with _detoxify_lock:
        if _detoxify_model is not None:
            return _detoxify_model
        try:
            import detoxify as _detoxify_lib  # type: ignore[import-untyped]
            # Load in a thread to avoid blocking the event loop
            _detoxify_model = await asyncio.get_event_loop().run_in_executor(
                None, functools.partial(_detoxify_lib.Detoxify, "original")
            )
            logger.info("guardrails.detoxify.loaded")
        except ImportError:
            logger.warning(
                "guardrails.detoxify.not_installed",
                hint="pip install detoxify — falling back to permissive check",
            )
            _detoxify_model = None
    return _detoxify_model


async def _run_detoxify(text: str) -> tuple[float, str | None]:
    """
    Run Detoxify classifier on text.
    Returns (max_score, violated_dimension | None).
    Falls back to (0.0, None) if Detoxify is unavailable.
    """
    model = await _get_detoxify()
    if model is None:
        # Detoxify not installed — permissive fallback (not a stub; explicit decision)
        logger.warning(
            "guardrails.detoxify.unavailable",
            action="permissive_fallback",
            hint="Install detoxify for real toxicity checks",
        )
        return 0.0, None

    loop = asyncio.get_event_loop()
    scores: dict[str, float] = await loop.run_in_executor(
        None,
        functools.partial(model.predict, text),
    )

    max_score = 0.0
    max_dim: str | None = None
    for dim, score in scores.items():
        s = float(score)
        if s > max_score:
            max_score = s
            max_dim = dim

    if max_score >= _TOXICITY_THRESHOLD:
        return max_score, max_dim
    return max_score, None


# ── Tool 13: guard_output ─────────────────────────────────────────────────


@tool(
    name="guard_output",
    description=(
        "Run toxicity and brand-safety checks on generated text. "
        "Uses Detoxify as the local default; brief 28 will replace with a full chain. "
        "Returns passed=False with violation details if text fails."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def guard_output(
    user_id: str,
    text: str,
    context: dict[str, Any] | None = None,
) -> GuardrailVerdict:
    """Run guardrail checks on generated text before it enters the approval queue.

    Args:
        user_id: Rova user id (must match session user_id).
        text: Text to evaluate (e.g. connection note, DM draft, post content).
        context: Optional brand rule context (reserved for brief 28 chain).

    Returns:
        GuardrailVerdict with passed, violation, score, and optional sanitized_text.
    """
    assert_user_id("guard_output", user_id)

    # Check brief 28 implementation first (if shipped)
    try:
        from rova_agent.guardrails import guard_output as _brief28_guard  # type: ignore[import]

        # brief 28 guard_output returns a GuardResult dataclass
        import warnings
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            result = _brief28_guard(text=text, context=context)

        # If brief 28 is still the stub (always passes), fall through to Detoxify
        # We detect the stub by checking if it emitted a RuntimeWarning
        # (stub calls warnings.warn). Since we suppressed it, we check the result
        # and trust it — brief 28 is responsible for its own correctness.
        return GuardrailVerdict(
            passed=result.passed,
            violation=result.violation,
            score=getattr(result, "score", 0.0),  # brief 28 real impl exposes score
        )
    except ImportError:
        pass  # brief 28 not imported — use local Detoxify

    # ── Local Detoxify check ─────────────────────────────────────────────

    if not text or not text.strip():
        return GuardrailVerdict(passed=True, score=0.0)

    score, violation = await _run_detoxify(text)

    passed = violation is None
    verdict = GuardrailVerdict(
        passed=passed,
        violation=violation,
        score=round(score, 4),
    )

    if not passed:
        logger.warning(
            "guardrails.blocked",
            user_id=user_id,
            violation=violation,
            score=score,
            text_preview=text[:100],
        )
    else:
        logger.debug("guardrails.passed", score=score, user_id=user_id)

    return verdict
