"""Tests for the prompt registry.

Verifies that all F-07 prompts load, frontmatter is parsed correctly, and
that the registry exposes the right public API.
"""

from __future__ import annotations

import pytest

from rova_agent.prompts.registry import _REGISTRY, all_records, get_prompt


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

F07_PROMPT_IDS = [
    "goals/f07_linkedin_interview/leader",
    "goals/f07_linkedin_interview/discoverer",
    "goals/f07_linkedin_interview/drafter",
    "goals/f07_linkedin_interview/actor",
    "system/terse_agent",
    "system/guardrail_toxicity",
    "system/guardrail_brand_safety",
    "drafts/linkedin_connect_note",
    "drafts/linkedin_warmup_comment",
    "drafts/linkedin_followup_dm_day4",
    "drafts/linkedin_followup_dm_day8",
    "drafts/linkedin_followup_dm_day14",
    "reflect/weekly_report",
    "reflect/learn",
    "discover/linkedin_recruiter_search",
]


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------


def test_registry_not_empty() -> None:
    """Registry must contain at least the F-07 prompt set."""
    assert len(_REGISTRY) >= len(F07_PROMPT_IDS), (
        f"Expected at least {len(F07_PROMPT_IDS)} prompts, got {len(_REGISTRY)}. "
        f"Missing: {set(F07_PROMPT_IDS) - set(_REGISTRY)}"
    )


@pytest.mark.parametrize("prompt_id", F07_PROMPT_IDS)
def test_all_f07_prompts_loaded(prompt_id: str) -> None:
    """Every F-07 prompt id must appear in the registry."""
    assert prompt_id in _REGISTRY, f"Prompt '{prompt_id}' not found in registry."


@pytest.mark.parametrize("prompt_id", F07_PROMPT_IDS)
def test_frontmatter_parsed(prompt_id: str) -> None:
    """Each prompt must have id, version, description, slot, variables in frontmatter."""
    rec = _REGISTRY[prompt_id]
    assert rec.id == prompt_id
    assert rec.version, f"Prompt '{prompt_id}' has empty version."
    assert rec.description, f"Prompt '{prompt_id}' has empty description."
    assert rec.slot in ("instructions", "description", "goal"), (
        f"Prompt '{prompt_id}' has invalid slot: {rec.slot}"
    )
    assert isinstance(rec.variables, list), (
        f"Prompt '{prompt_id}' variables must be a list, got {type(rec.variables)}"
    )


def test_get_prompt_returns_body() -> None:
    """get_prompt() returns non-empty body string."""
    body = get_prompt("system/terse_agent")
    assert isinstance(body, str)
    assert len(body) > 10


def test_get_prompt_unknown_raises() -> None:
    """get_prompt() raises KeyError for unknown id."""
    with pytest.raises(KeyError, match="not found in registry"):
        get_prompt("goals/does_not_exist/phantom")


def test_all_records_returns_list() -> None:
    """all_records() must return a non-empty list of PromptRecord objects."""
    records = all_records()
    assert len(records) >= len(F07_PROMPT_IDS)
    ids = {r.id for r in records}
    assert set(F07_PROMPT_IDS).issubset(ids)


@pytest.mark.parametrize("prompt_id", F07_PROMPT_IDS)
def test_sha256_is_hex(prompt_id: str) -> None:
    """SHA256 field must be a 64-char hex string."""
    rec = _REGISTRY[prompt_id]
    assert len(rec.sha256) == 64
    assert all(c in "0123456789abcdef" for c in rec.sha256)


def test_terse_agent_contains_thought_directive() -> None:
    """system/terse_agent prompt must mention thought/action/outcome."""
    body = get_prompt("system/terse_agent")
    assert "thought" in body.lower()
    assert "action" in body.lower()
    assert "outcome" in body.lower()


def test_leader_mentions_deeplink() -> None:
    """F-07 leader prompt must reference deeplink (ADR-007)."""
    body = get_prompt("goals/f07_linkedin_interview/leader")
    assert "deeplink" in body.lower()


def test_connect_note_mentions_deeplink() -> None:
    """connect_note draft prompt must specify deeplink delivery."""
    body = get_prompt("drafts/linkedin_connect_note")
    assert "deeplink" in body.lower()
