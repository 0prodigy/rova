"""
Chain integration tests (brief 28).

Tests:
  - Toxic input → chain blocks at toxicity stage, skips brand check.
  - Brand violation → chain blocks at brand stage.
  - Clean input → chain passes, guardrail_events row written.
  - Re-draft scenario: mocked Gemini returns unsafe on first call, safe on second.
  - GuardrailRunPaused raised after VIOLATIONS_PER_RUN_LIMIT blocks.
  - guard_output() compat wrapper returns correct GuardResult.
  - cache hit: second call with same text uses cache, skips Gemini.
"""

from __future__ import annotations

import json
from unittest.mock import MagicMock, call, patch

import pytest

from rova_agent.guardrails import GuardrailRunPaused, Verdict, guard_output
from rova_agent.guardrails.chain import (
    VIOLATIONS_PER_RUN_LIMIT,
    _cache,
    _run_violations,
    reset_run_violations,
    run,
)


# ── Fixtures ──────────────────────────────────────────────────────────────────

@pytest.fixture(autouse=True)
def clear_chain_state():
    """Clear in-process cache and violation counters between tests."""
    _cache.clear()
    _run_violations.clear()
    yield
    _cache.clear()
    _run_violations.clear()


def _toxic_verdict() -> Verdict:
    return Verdict.block(score=0.9, flags=["hate"], suggestion="Remove hateful content.")


def _clean_verdict() -> Verdict:
    return Verdict.pass_clean()


def _brand_block_verdict() -> Verdict:
    return Verdict.block(score=0.75, flags=["off_limits_topic"], suggestion="Remove politics.")


# ── Toxicity blocks ───────────────────────────────────────────────────────────

def test_chain_blocks_on_toxicity():
    """If check_toxicity returns ok=False, chain returns ok=False immediately."""
    with (
        patch("rova_agent.guardrails.chain.check_toxicity", return_value=_toxic_verdict()) as mock_tox,
        patch("rova_agent.guardrails.chain.check_brand_safety") as mock_brand,
        patch("rova_agent.guardrails.chain._write_guardrail_event"),
        patch("rova_agent.guardrails.chain._emit_langfuse_event"),
    ):
        verdict = run("hateful text", user_id="user-1", subject="test", action_type="post")

    assert verdict.ok is False
    assert verdict.flags == ["hate"]
    # Brand check must NOT be called
    mock_brand.assert_not_called()


# ── Brand blocks ──────────────────────────────────────────────────────────────

def test_chain_blocks_on_brand_safety():
    """If toxicity passes but brand_safety blocks, chain returns ok=False."""
    with (
        patch("rova_agent.guardrails.chain.check_toxicity", return_value=_clean_verdict()),
        patch("rova_agent.guardrails.chain.check_brand_safety", return_value=_brand_block_verdict()),
        patch("rova_agent.guardrails.chain._write_guardrail_event"),
        patch("rova_agent.guardrails.chain._emit_langfuse_event"),
    ):
        verdict = run(
            "Clean text about politics.", user_id="user-1", subject="test", action_type="post"
        )

    assert verdict.ok is False
    assert "off_limits_topic" in verdict.flags


# ── Full pass ─────────────────────────────────────────────────────────────────

def test_chain_passes_clean_content():
    """Both stages pass → verdict ok=True."""
    with (
        patch("rova_agent.guardrails.chain.check_toxicity", return_value=_clean_verdict()),
        patch("rova_agent.guardrails.chain.check_brand_safety", return_value=_clean_verdict()),
        patch("rova_agent.guardrails.chain._write_guardrail_event") as mock_write,
        patch("rova_agent.guardrails.chain._emit_langfuse_event"),
    ):
        verdict = run("Great product announcement!", user_id="user-1", subject="test", action_type="post")

    assert verdict.ok is True
    # Event must be written even for passes (audit trail requirement)
    mock_write.assert_called_once()


# ── Cache behaviour ───────────────────────────────────────────────────────────

def test_cache_hit_skips_classifiers():
    """Second call with identical text must use cache without calling classifiers."""
    text = "Unique test content for cache check."

    with (
        patch("rova_agent.guardrails.chain.check_toxicity", return_value=_clean_verdict()) as mock_tox,
        patch("rova_agent.guardrails.chain.check_brand_safety", return_value=_clean_verdict()) as mock_brand,
        patch("rova_agent.guardrails.chain._write_guardrail_event"),
        patch("rova_agent.guardrails.chain._emit_langfuse_event"),
    ):
        run(text, user_id="user-1", subject="test", action_type="post")
        run(text, user_id="user-1", subject="test", action_type="post")

    # classifiers called only once (first call)
    assert mock_tox.call_count == 1
    assert mock_brand.call_count == 1


# ── Per-run violation counter + GuardrailRunPaused ────────────────────────────

def test_run_paused_after_limit():
    """
    After VIOLATIONS_PER_RUN_LIMIT unique blocks in the same run,
    GuardrailRunPaused must be raised.
    """
    run_id = "run-pause-test"

    def _make_unique_toxic(idx: int) -> Verdict:
        return Verdict.block(score=0.9, flags=["hate"], suggestion=f"block {idx}")

    with (
        patch("rova_agent.guardrails.chain.check_toxicity", side_effect=[
            _make_unique_toxic(i) for i in range(VIOLATIONS_PER_RUN_LIMIT + 1)
        ]),
        patch("rova_agent.guardrails.chain._write_guardrail_event"),
        patch("rova_agent.guardrails.chain._emit_langfuse_event"),
    ):
        with pytest.raises(GuardrailRunPaused):
            for i in range(VIOLATIONS_PER_RUN_LIMIT + 1):
                # Use distinct text each time to avoid cache hits
                run(
                    f"Toxic text variant {i}",
                    user_id="user-1",
                    subject="test",
                    action_type="post",
                    run_id=run_id,
                )


def test_reset_run_violations():
    """reset_run_violations clears the counter so a resumed run starts fresh."""
    run_id = "run-reset-test"
    _run_violations[run_id] = 5
    reset_run_violations(run_id)
    assert _run_violations.get(run_id) is None


# ── Re-draft scenario ─────────────────────────────────────────────────────────

def test_redraft_workflow():
    """
    Simulate goal_loop.py re-draft: first call blocks, second call (with cleaned text) passes.
    This tests the caller-side redraft pattern that goal_loop.py implements.
    """
    bad_text = "Hateful content here."
    good_text = "Professional and helpful content."

    toxic_verdict = _toxic_verdict()
    clean_verdict = _clean_verdict()

    with (
        patch(
            "rova_agent.guardrails.chain.check_toxicity",
            side_effect=[toxic_verdict, clean_verdict],
        ),
        patch("rova_agent.guardrails.chain.check_brand_safety", return_value=_clean_verdict()),
        patch("rova_agent.guardrails.chain._write_guardrail_event"),
        patch("rova_agent.guardrails.chain._emit_langfuse_event"),
    ):
        first = run(bad_text, user_id="user-1", subject="test", action_type="post")
        assert first.ok is False

        # Caller (goal_loop) re-drafts and calls again with cleaned text
        second = run(good_text, user_id="user-1", subject="test", action_type="post")
        assert second.ok is True


# ── guard_output() compat wrapper ─────────────────────────────────────────────

def test_guard_output_compat_pass():
    """guard_output() must return GuardResult with .passed=True for clean content."""
    with (
        patch("rova_agent.guardrails.chain.check_toxicity", return_value=_clean_verdict()),
        patch("rova_agent.guardrails.chain.check_brand_safety", return_value=_clean_verdict()),
        patch("rova_agent.guardrails.chain._write_guardrail_event"),
        patch("rova_agent.guardrails.chain._emit_langfuse_event"),
    ):
        result = guard_output("Great content!", context={"run_id": "r1", "goal": "f07"})

    assert result.passed is True
    assert result.violation is None


def test_guard_output_compat_block():
    """guard_output() must return GuardResult with .passed=False for toxic content."""
    with (
        patch("rova_agent.guardrails.chain.check_toxicity", return_value=_toxic_verdict()),
        patch("rova_agent.guardrails.chain._write_guardrail_event"),
        patch("rova_agent.guardrails.chain._emit_langfuse_event"),
    ):
        result = guard_output("Hateful text", context={"run_id": "r1", "goal": "f07"})

    assert result.passed is False
    assert result.violation is not None
    assert "hate" in result.violation


# ── guardrail_events write is called for every run ───────────────────────────

def test_event_written_for_pass():
    """guardrail_events row must be written even on a clean pass."""
    with (
        patch("rova_agent.guardrails.chain.check_toxicity", return_value=_clean_verdict()),
        patch("rova_agent.guardrails.chain.check_brand_safety", return_value=_clean_verdict()),
        patch("rova_agent.guardrails.chain._write_guardrail_event") as mock_write,
        patch("rova_agent.guardrails.chain._emit_langfuse_event"),
    ):
        run("Safe content", user_id="u1", subject="post", action_type="comment")

    mock_write.assert_called_once()
    kwargs = mock_write.call_args.kwargs
    assert kwargs["verdict"].ok is True


def test_event_written_for_block():
    """guardrail_events row must be written on a block with severity=block."""
    with (
        patch("rova_agent.guardrails.chain.check_toxicity", return_value=_toxic_verdict()),
        patch("rova_agent.guardrails.chain._write_guardrail_event") as mock_write,
        patch("rova_agent.guardrails.chain._emit_langfuse_event"),
    ):
        run("Bad content", user_id="u1", subject="post", action_type="dm")

    mock_write.assert_called_once()
    kwargs = mock_write.call_args.kwargs
    assert kwargs["verdict"].ok is False
