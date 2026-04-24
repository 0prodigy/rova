"""
Guardrail chain (brief 28).

`run(text, user_id, subject, action_type) -> Verdict`

Sequence:
  1. toxicity check (Gemini)
  2. on pass → brand_safety check (keyword fast-path + Gemini)
  3. on any block → write guardrail_events row, return Verdict(ok=False)
  4. on pass → write guardrail_events row (severity='pass'), return Verdict(ok=True)

Chain pauses the run after 3 violations in a single run (raises GuardrailRunPaused).
Caller (draft_assets in goal_loop.py) decides whether to redraft before calling again.

OTel span emitted for every call.
Langfuse event emitted for every Gemini call (via the existing langfuse client).
"""

from __future__ import annotations

import hashlib
import json
import uuid as _uuid
from datetime import datetime, timezone
from typing import Any

import structlog

from rova_agent.guardrails.brand_safety import check_brand_safety
from rova_agent.guardrails.toxicity import check_toxicity
from rova_agent.guardrails.types import Verdict

logger = structlog.get_logger(__name__)

# ── In-process 24h result cache: sha256(text) -> Verdict ─────────────────────
# TTL is implicit: process restarts clear it. Same content → same verdict.
_cache: dict[str, Verdict] = {}

# ── Run-level violation counter: run_id -> int ────────────────────────────────
_run_violations: dict[str, int] = {}
VIOLATIONS_PER_RUN_LIMIT = 3


class GuardrailRunPaused(RuntimeError):
    """Raised when a run exceeds VIOLATIONS_PER_RUN_LIMIT blocks."""


# ── Public entry point ────────────────────────────────────────────────────────


def run(
    text: str,
    user_id: str,
    subject: str,
    action_type: str,
    *,
    run_id: str | None = None,
) -> Verdict:
    """
    Run the full guardrail chain.

    Args:
        text        — Content to evaluate.
        user_id     — Supabase user UUID (for brand-voice lookup + event audit trail).
        subject     — What is being guarded (e.g. 'linkedin_connection_note', 'ig_comment').
        action_type — Tool / action identifier (e.g. 'connect', 'dm', 'comment').
        run_id      — Optional agent run UUID. Used to track per-run violation counts.

    Returns:
        Verdict with ok=True if all checks pass, ok=False if any block.

    Raises:
        GuardrailRunPaused — when the run accumulates > VIOLATIONS_PER_RUN_LIMIT blocks.
    """
    content_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()

    # Cache hit: still write an event row for the audit trail, but skip classifiers
    if content_hash in _cache:
        cached = _cache[content_hash]
        _write_guardrail_event(
            user_id=user_id,
            run_id=run_id,
            category="toxicity",
            verdict=cached,
            subject=subject,
            action_type=action_type,
            text=text,
            cached=True,
        )
        if not cached.ok and run_id:
            _increment_violations(run_id)
        return cached

    verdict = _run_chain(text, user_id, subject, action_type, run_id=run_id)
    _cache[content_hash] = verdict

    if not verdict.ok and run_id:
        violations = _increment_violations(run_id)
        if violations >= VIOLATIONS_PER_RUN_LIMIT:
            logger.warning(
                "guardrail.run_paused",
                run_id=run_id,
                violations=violations,
                limit=VIOLATIONS_PER_RUN_LIMIT,
            )
            raise GuardrailRunPaused(
                f"Run {run_id} paused: {violations} guardrail violations "
                f"(limit {VIOLATIONS_PER_RUN_LIMIT})."
            )

    return verdict


# ── Internal chain ────────────────────────────────────────────────────────────


def _run_chain(
    text: str,
    user_id: str,
    subject: str,
    action_type: str,
    *,
    run_id: str | None,
) -> Verdict:
    with _otel_span("rova.guardrail.chain", user_id=user_id, run_id=run_id or ""):
        # Stage 1: toxicity
        tox_verdict = check_toxicity(text)
        _emit_langfuse_event("toxicity", tox_verdict, subject)

        if not tox_verdict.ok:
            _write_guardrail_event(
                user_id=user_id,
                run_id=run_id,
                category="toxicity",
                verdict=tox_verdict,
                subject=subject,
                action_type=action_type,
                text=text,
            )
            logger.info(
                "guardrail.blocked",
                stage="toxicity",
                flags=tox_verdict.flags,
                score=tox_verdict.score,
            )
            return tox_verdict

        # Stage 2: brand safety
        brand_verdict = check_brand_safety(text, user_id, action_type)
        _emit_langfuse_event("brand_safety", brand_verdict, subject)

        if not brand_verdict.ok:
            _write_guardrail_event(
                user_id=user_id,
                run_id=run_id,
                category="brand_safety",
                verdict=brand_verdict,
                subject=subject,
                action_type=action_type,
                text=text,
            )
            logger.info(
                "guardrail.blocked",
                stage="brand_safety",
                flags=brand_verdict.flags,
                score=brand_verdict.score,
            )
            return brand_verdict

        # All stages passed
        _write_guardrail_event(
            user_id=user_id,
            run_id=run_id,
            category="toxicity",
            verdict=tox_verdict,
            subject=subject,
            action_type=action_type,
            text=text,
        )
        logger.debug("guardrail.passed", user_id=user_id, action_type=action_type)
        return Verdict.pass_clean()


# ── DB write ──────────────────────────────────────────────────────────────────


def _write_guardrail_event(
    *,
    user_id: str,
    run_id: str | None,
    category: str,
    verdict: Verdict,
    subject: str,
    action_type: str,
    text: str,
    cached: bool = False,
) -> None:
    """
    Write a row to guardrail_events. Fire-and-forget (non-fatal on error).

    content_redacted = first 40 chars + sha256 hash, as specified in brief 28.
    input_snippet    = first 400 chars (safe to store; table allows 2000).
    """
    try:
        from supabase import create_client

        from rova_agent.settings import get_settings

        s = get_settings()
        client = create_client(s.SUPABASE_URL, s.SUPABASE_SERVICE_ROLE_KEY)

        content_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()
        content_redacted = text[:40] + f"  [sha256:{content_hash[:16]}]"

        severity = "pass" if verdict.ok else "block"
        blocked = not verdict.ok

        detail: dict[str, Any] = {
            "flags": verdict.flags,
            "suggestion": verdict.suggestion,
            "subject": subject,
            "cached": cached,
            "content_redacted": content_redacted,
        }

        row = {
            "id": str(_uuid.uuid4()),
            "user_id": user_id,
            "run_id": run_id,
            "category": category,
            "severity": severity,
            "tool_name": action_type,
            "input_snippet": text[:400],
            "score": round(verdict.score, 4) if verdict.score else None,
            "threshold": 0.6,
            "detail": detail,
            "blocked": blocked,
            "occurred_at": datetime.now(timezone.utc).isoformat(),
        }

        client.table("guardrail_events").insert(row).execute()

    except Exception as exc:
        # Non-fatal: log but don't crash the chain
        logger.warning("guardrail.event_write_failed", error=str(exc))


# ── Per-run violation tracking ────────────────────────────────────────────────


def _increment_violations(run_id: str) -> int:
    count = _run_violations.get(run_id, 0) + 1
    _run_violations[run_id] = count
    return count


def reset_run_violations(run_id: str) -> None:
    """Clear violation counter for a run (call after resuming from pause)."""
    _run_violations.pop(run_id, None)


# ── OTel span helper ──────────────────────────────────────────────────────────


def _otel_span(name: str, **attrs):
    from contextlib import contextmanager

    @contextmanager
    def _span():
        try:
            from rova_agent.observability.otel import get_tracer

            tracer = get_tracer()
            with tracer.start_as_current_span(name) as span:
                for k, v in attrs.items():
                    if v:
                        span.set_attribute(k, str(v))
                yield span
        except Exception:
            yield None

    return _span()


# ── Langfuse event ────────────────────────────────────────────────────────────


def _emit_langfuse_event(stage: str, verdict: Verdict, subject: str) -> None:
    try:
        from rova_agent.observability.langfuse_client import get_langfuse

        lf = get_langfuse()
        trace = lf.trace(
            name=f"rova.guardrail.{stage}",
            metadata={
                "subject": subject,
                "ok": verdict.ok,
                "score": verdict.score,
                "flags": verdict.flags,
            },
        )
        trace.update(output={"verdict": "pass" if verdict.ok else "block"})
    except Exception:
        pass  # Observability is non-fatal
