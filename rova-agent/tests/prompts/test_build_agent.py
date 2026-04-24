"""Tests for build_agent() — verifies Agno Agent is constructed with correct
description and instructions from the registry.

These tests mock the Agno Agent class to avoid a live LLM call.
"""

from __future__ import annotations

import sys
from types import ModuleType
from unittest.mock import MagicMock, patch

import pytest


def _install_agno_mock() -> None:
    """Install a lightweight mock of agno so tests run without installing the package."""
    if "agno" not in sys.modules:
        agno_mock = ModuleType("agno")
        agent_mod = ModuleType("agno.agent")
        models_mod = ModuleType("agno.models")
        google_mod = ModuleType("agno.models.google")

        class _MockAgent:
            def __init__(self, **kwargs):  # noqa: ANN001
                self.__dict__.update(kwargs)

        class _MockGemini:
            def __init__(self, id: str):  # noqa: A002
                self.id = id

        agent_mod.Agent = _MockAgent
        google_mod.Gemini = _MockGemini
        agno_mock.agent = agent_mod
        agno_mock.models = models_mod
        models_mod.google = google_mod

        sys.modules["agno"] = agno_mock
        sys.modules["agno.agent"] = agent_mod
        sys.modules["agno.models"] = models_mod
        sys.modules["agno.models.google"] = google_mod


_install_agno_mock()

from rova_agent.prompts.registry import build_agent  # noqa: E402 — must come after mock


CANONICAL_VARS = {
    "user_brand_voice": "concise, peer-to-peer",
    "goal_metric": "1 interview in 30 days",
    "account_handle": "akash-lyric",
    "rate_budget": "70",
    "cost_budget": "4.80",
    "previous_outcomes": "{}",
    "weekly_progress": "{}",
}


def test_build_agent_drafter_returns_agent() -> None:
    """build_agent for drafter role returns an Agent object."""
    agent = build_agent(
        role="drafter",
        goal_slug="f07_linkedin_interview",
        tools=[],
        storage=None,
        **CANONICAL_VARS,
    )
    assert agent is not None
    assert agent.name == "f07_linkedin_interview/drafter"


def test_build_agent_description_populated() -> None:
    """Agent description matches prompt record description."""
    from rova_agent.prompts.registry import _REGISTRY

    agent = build_agent(
        role="drafter",
        goal_slug="f07_linkedin_interview",
        tools=[],
        storage=None,
        **CANONICAL_VARS,
    )
    expected_description = _REGISTRY["goals/f07_linkedin_interview/drafter"].description
    assert agent.description == expected_description


def test_build_agent_instructions_contain_terse_suffix() -> None:
    """Instructions contain terse_agent appendix (thought/action/outcome clause)."""
    agent = build_agent(
        role="leader",
        goal_slug="f07_linkedin_interview",
        tools=[],
        storage=None,
        **CANONICAL_VARS,
    )
    assert "thought" in agent.instructions.lower()
    assert "outcome" in agent.instructions.lower()


def test_build_agent_instructions_contain_rendered_var() -> None:
    """Rendered variable appears in instructions."""
    agent = build_agent(
        role="actor",
        goal_slug="f07_linkedin_interview",
        tools=[],
        storage=None,
        account_handle="akash-lyric",
        rate_budget="70",
        cost_budget="4.80",
    )
    assert "akash-lyric" in agent.instructions


def test_build_agent_unknown_role_raises() -> None:
    """build_agent raises KeyError for unknown role."""
    with pytest.raises(KeyError):
        build_agent(
            role="phantom_role",
            goal_slug="f07_linkedin_interview",
            tools=[],
            storage=None,
        )


def test_build_agent_missing_variable_raises() -> None:
    """build_agent raises ValueError if a declared variable is missing."""
    with pytest.raises(ValueError, match="missing required variables"):
        build_agent(
            role="leader",
            goal_slug="f07_linkedin_interview",
            tools=[],
            storage=None,
            # deliberately omit most variables
            user_brand_voice="test",
        )
