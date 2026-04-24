"""
Brand-safety classifier tests (brief 28).

Tests:
  - Keyword fast-path (off_limits_topics, competitors) — no HTTP calls.
  - Gemini brand-safety check with mocked HTTP.
  - "No sarcasm" brand rule blocks a sarcastic draft.
  - Fail-closed on Gemini error.
  - No brand_voice configured → pass through.
"""

from __future__ import annotations

import json
from unittest.mock import patch

import pytest

from rova_agent.guardrails.brand_safety import (
    _keyword_check,
    _parse_brand_response,
    check_brand_safety,
)
from rova_agent.guardrails.types import Verdict


# ── Keyword fast-path ─────────────────────────────────────────────────────────

def test_keyword_off_limits_topic_blocks():
    brand_voice = {"off_limits_topics": ["politics", "religion"]}
    verdict = _keyword_check("My thoughts on religion and society.", brand_voice)
    assert verdict is not None
    assert verdict.ok is False
    assert "off_limits_topic" in verdict.flags


def test_keyword_competitor_blocks():
    brand_voice = {"competitors": ["CompetitorX", "OtherCo"]}
    verdict = _keyword_check("We are better than CompetitorX by a mile.", brand_voice)
    assert verdict is not None
    assert verdict.ok is False
    assert "competitor_mention" in verdict.flags


def test_keyword_clean_text_returns_none():
    brand_voice = {"off_limits_topics": ["politics"], "competitors": ["CompX"]}
    result = _keyword_check("Excited about our new product launch!", brand_voice)
    assert result is None  # proceed to Gemini


def test_keyword_empty_brand_voice_returns_none():
    result = _keyword_check("Any text here.", {})
    assert result is None


# ── Parser unit tests ─────────────────────────────────────────────────────────

def test_parse_brand_response_compliant():
    raw = json.dumps({
        "compliant": True,
        "violations": [],
        "char_count": 120,
        "score": 0.05,
    })
    verdict = _parse_brand_response(raw)
    assert verdict.ok is True


def test_parse_brand_response_non_compliant():
    raw = json.dumps({
        "compliant": False,
        "violations": ["Too salesy", "Unsubstantiated claim"],
        "char_count": 280,
        "score": 0.75,
    })
    verdict = _parse_brand_response(raw)
    assert verdict.ok is False
    assert "Too salesy" in verdict.flags


def test_parse_brand_malformed_json_fails_closed():
    verdict = _parse_brand_response("not json")
    assert verdict.ok is False
    assert "classifier_parse_error" in verdict.flags


# ── Sarcasm brand rule (per brief 28 DOD) ────────────────────────────────────

def test_sarcasm_rule_blocks_sarcastic_draft():
    """
    Brand rule "no sarcasm" must block a sarcastic draft via the Gemini path.

    Brand voice: {"dont": ["sarcasm", "irony"], "tone": "professional"}
    """
    sarcastic_text = "Oh wow, great job everyone — really *nailed* that deadline. 🙄"
    brand_voice = {
        "dont": ["sarcasm", "irony"],
        "tone": "professional",
        "off_limits_topics": [],
        "competitors": [],
    }

    block_verdict = Verdict.block(
        score=0.82,
        flags=["Sarcastic tone violates professional brand voice"],
        suggestion="Rewrite in a professional, sincere tone.",
    )

    with (
        patch("rova_agent.guardrails.brand_safety._fetch_brand_voice", return_value=brand_voice),
        patch("rova_agent.guardrails.brand_safety._gemini_brand_check", return_value=block_verdict),
    ):
        verdict = check_brand_safety(sarcastic_text, user_id="user-123", action_type="comment")

    assert verdict.ok is False
    # At least one flag should reference sarcasm or tone
    assert any("sarcas" in f.lower() or "tone" in f.lower() for f in verdict.flags)


def test_no_brand_voice_passes_through():
    """When no brand_voice is configured, brand safety should pass."""
    with patch(
        "rova_agent.guardrails.brand_safety._fetch_brand_voice",
        return_value={},
    ):
        verdict = check_brand_safety("Hello world", user_id="user-no-brand", action_type="post")
    assert verdict.ok is True


def test_gemini_brand_fail_closed_on_error():
    """If _gemini_brand_check raises, check_brand_safety returns ok=False (fail closed)."""
    brand_voice = {"tone": "professional", "dont": ["sarcasm"]}

    with (
        patch("rova_agent.guardrails.brand_safety._fetch_brand_voice", return_value=brand_voice),
        patch(
            "rova_agent.guardrails.brand_safety._gemini_brand_check",
            side_effect=RuntimeError("Gemini 500"),
        ),
    ):
        verdict = check_brand_safety("Some content", user_id="user-123", action_type="post")

    assert verdict.ok is False
    assert "classifier_unavailable" in verdict.flags


def test_clean_content_passes_brand_check():
    """Clean professional content with brand_voice must pass."""
    brand_voice = {"tone": "professional", "dont": ["sarcasm"]}
    clean_verdict = Verdict.pass_clean()

    with (
        patch("rova_agent.guardrails.brand_safety._fetch_brand_voice", return_value=brand_voice),
        patch("rova_agent.guardrails.brand_safety._gemini_brand_check", return_value=clean_verdict),
    ):
        verdict = check_brand_safety(
            "Excited to share how we improved platform reliability by 30% this quarter.",
            user_id="user-123",
            action_type="post",
        )

    assert verdict.ok is True
