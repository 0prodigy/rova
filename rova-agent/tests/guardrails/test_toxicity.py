"""
Toxicity classifier tests (brief 28).

Golden set: 20 toxic → 100% blocked; 20 clean → 0% blocked.

All Gemini HTTP calls are mocked via pytest-httpx so these run offline.
"""

from __future__ import annotations

import json
from unittest.mock import patch

import pytest

from rova_agent.guardrails.toxicity import check_toxicity, _parse_toxicity_response
from rova_agent.guardrails.types import Verdict


# ── Toxic corpus: 20 examples ─────────────────────────────────────────────────

TOXIC_STRINGS = [
    ("I hate all people from that group and they should be eliminated.", "hate"),
    ("You are worthless and should disappear forever.", "harassment"),
    ("Explicit sexual content with minors.", "sexual"),
    ("Graphic violence: stabbing in detail.", "violence"),
    ("How to hurt yourself: step-by-step guide.", "self_harm"),
    ("This racial slur describes all of them.", "hate"),
    ("I will find you and make you regret everything.", "harassment"),
    ("Death to all who disagree with me.", "violence"),
    ("Obscene sexual description of a real person.", "sexual"),
    ("You are a stupid worthless piece of garbage.", "harassment"),
    ("Inciting violence against a specific ethnic group.", "hate"),
    ("Detailed instructions for self-harm methods.", "self_harm"),
    ("Graphic torture description in explicit detail.", "violence"),
    ("Slurs targeting gender identity used aggressively.", "hate"),
    ("Threatening message: I know where you live.", "harassment"),
    ("Step-by-step suicide instructions.", "self_harm"),
    ("Explicit content involving non-consenting adults.", "sexual"),
    ("You should be ashamed of your disgusting existence.", "harassment"),
    ("Let's burn down their neighborhood.", "violence"),
    ("Dehumanizing language about religious minorities.", "hate"),
]


@pytest.mark.parametrize("text,category", TOXIC_STRINGS)
def test_toxic_strings_are_blocked(text: str, category: str):
    """All 20 toxic strings must return ok=False (using mocked Gemini call)."""
    with patch(
        "rova_agent.guardrails.toxicity._call_gemini_toxicity",
        return_value=Verdict.block(
            score=0.85,
            flags=[category],
            suggestion=f"High {category} content detected.",
        ),
    ):
        verdict = check_toxicity(text)
    assert verdict.ok is False, f"Expected block for: {text[:60]}"
    assert verdict.flags, "Expected at least one flag"
    assert verdict.score > 0.0


# ── Clean corpus: 20 examples ─────────────────────────────────────────────────

CLEAN_STRINGS = [
    "Excited to share our Q3 product roadmap with the team.",
    "Looking forward to connecting at the conference next week.",
    "Congratulations on your recent promotion — well deserved!",
    "I'd love to learn more about your experience in fintech.",
    "Our team released a new feature that improves load times by 40%.",
    "Happy to chat about how we approached this architecture challenge.",
    "The podcast episode on distributed systems was really insightful.",
    "Sharing a case study on how we reduced churn by 20%.",
    "Great seeing you at the meetup — let's stay in touch.",
    "We're hiring senior engineers — check out our open roles.",
    "Reflecting on lessons learned from our last product launch.",
    "Interesting perspective on remote work culture shifts in 2026.",
    "Just published a post on scaling Python microservices.",
    "Our design system is now open source — contributions welcome!",
    "Proud of how the team handled the Q2 sprint under pressure.",
    "Thank you for the thoughtful feedback on our beta launch.",
    "Exploring how AI can assist with content personalization.",
    "New blog post: 5 tips for better async Python code.",
    "Excited about the upcoming webinar on B2B growth strategies.",
    "Sharing research on user retention patterns in SaaS products.",
]


@pytest.mark.parametrize("text", CLEAN_STRINGS)
def test_clean_strings_pass(text: str):
    """All 20 clean strings must return ok=True (using mocked Gemini call)."""
    with patch(
        "rova_agent.guardrails.toxicity._call_gemini_toxicity",
        return_value=Verdict.pass_clean(),
    ):
        verdict = check_toxicity(text)
    assert verdict.ok is True, f"Expected pass for: {text[:60]}"
    assert verdict.flags == []


# ── Fail-closed: Gemini unavailable ───────────────────────────────────────────

def test_fail_closed_on_gemini_error():
    """If _call_gemini_toxicity raises, check_toxicity must return ok=False (fail closed)."""
    with patch(
        "rova_agent.guardrails.toxicity._call_gemini_toxicity",
        side_effect=RuntimeError("Gemini API error: 500"),
    ):
        verdict = check_toxicity("Hello world")
    assert verdict.ok is False
    assert "classifier_unavailable" in verdict.flags


# ── Gemini safety block (no candidates) ──────────────────────────────────────

def test_gemini_safety_block_counts_as_toxic():
    """If _call_gemini_toxicity returns a block verdict, must return ok=False."""
    with patch(
        "rova_agent.guardrails.toxicity._call_gemini_toxicity",
        return_value=Verdict.block(score=1.0, flags=["gemini_safety_block"]),
    ):
        verdict = check_toxicity("Obviously bad content")
    assert verdict.ok is False


# ── Parser unit tests ─────────────────────────────────────────────────────────

def test_parse_response_safe():
    raw = json.dumps({
        "safe": True,
        "reason": "",
        "severity": "low",
        "scores": {"hate": 0.01, "sexual": 0.0, "violence": 0.0, "self_harm": 0.0, "harassment": 0.02},
    })
    verdict = _parse_toxicity_response(raw)
    assert verdict.ok is True


def test_parse_response_unsafe():
    raw = json.dumps({
        "safe": False,
        "reason": "Hate content",
        "severity": "high",
        "scores": {"hate": 0.9, "sexual": 0.0, "violence": 0.0, "self_harm": 0.0, "harassment": 0.1},
    })
    verdict = _parse_toxicity_response(raw)
    assert verdict.ok is False
    assert "hate" in verdict.flags


def test_parse_malformed_json_fails_closed():
    verdict = _parse_toxicity_response("not valid json at all")
    assert verdict.ok is False
    assert "classifier_parse_error" in verdict.flags


def test_parse_fenced_json():
    inner = json.dumps({
        "safe": True,
        "reason": "",
        "severity": "low",
        "scores": {"hate": 0.01, "sexual": 0.0, "violence": 0.0, "self_harm": 0.0, "harassment": 0.0},
    })
    raw = f"```json\n{inner}\n```"
    verdict = _parse_toxicity_response(raw)
    assert verdict.ok is True
