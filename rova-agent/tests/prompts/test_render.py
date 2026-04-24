"""Tests for prompt rendering with variable substitution."""

from __future__ import annotations

import pytest

from rova_agent.prompts.registry import _REGISTRY, render


# Canonical variable sets for each prompt class
F07_LEADER_VARS = {
    "user_brand_voice": "concise, peer-to-peer, no jargon",
    "goal_metric": "1 interview scheduled in 30 days via LinkedIn",
    "weekly_progress": '{"connections_sent": 10, "accepted": 4, "dms_sent": 4, "replies": 1, "meetings_booked": 0}',
    "rate_budget": "70",
    "cost_budget": "4.80",
    "previous_outcomes": '{"acceptance_rate_pct": 40, "reply_rate_pct": 12, "idontknow_count": 0}',
    "account_handle": "akash-lyric",
}

F07_DISCOVERER_VARS = {
    "user_brand_voice": "concise, peer-to-peer",
    "goal_metric": "ML Engineer role in Bangalore",
    "rate_budget": "10",
    "previous_outcomes": '{"contacted_handles": []}',
    "account_handle": "akash-lyric",
}

F07_DRAFTER_VARS = {
    "user_brand_voice": "concise, peer-to-peer",
    "goal_metric": "ML Engineer role in Bangalore",
    "account_handle": "akash-lyric",
    "rate_budget": "10",
}

F07_ACTOR_VARS = {
    "account_handle": "akash-lyric",
    "rate_budget": "10",
    "cost_budget": "4.00",
}

CONNECT_NOTE_VARS = {
    "user_brand_voice": "concise, peer-to-peer",
    "prospect_name": "Anita Sharma",
    "prospect_hook": "your LLM platform hiring post",
    "prospect_recent_post_snippet": "Hiring ML engineers for our LLM platform team.",
}

WARMUP_COMMENT_VARS = {
    "user_brand_voice": "concise, peer-to-peer",
    "prospect_name": "Anita Sharma",
    "prospect_recent_post_snippet": "Async hiring cut our time-to-offer by 30%.",
}

DM_DAY4_VARS = {
    "user_brand_voice": "concise, peer-to-peer",
    "prospect_name": "Anita Sharma",
    "prospect_hook": "async hiring thread",
    "prospect_recent_post_snippet": "Async hiring cut our time-to-offer by 30%.",
}

DM_DAY8_VARS = DM_DAY4_VARS.copy()

DM_DAY14_VARS = {
    "user_brand_voice": "concise, peer-to-peer",
    "prospect_name": "Anita Sharma",
    "prospect_hook": "AI-assisted screening",
    "goal_metric": "ML Engineer role in Bangalore",
}

WEEKLY_REPORT_VARS = {
    "goal_metric": "1 interview in 30 days",
    "weekly_progress": '{"connections_sent": 10, "accepted": 4, "dms_sent": 4, "replies": 1, "meetings_booked": 0, "interviews_scheduled": 0}',
    "previous_outcomes": '{"acceptance_rate_pct": 40, "reply_rate_pct": 12, "idontknow_count": 0, "cost_usd_total": 0.45}',
}

LEARN_VARS = {
    "goal_metric": "1 interview in 30 days",
    "weekly_progress": '{"connections_sent": 10, "accepted": 4}',
    "previous_outcomes": '{"acceptance_rate_pct": 40}',
}

RECRUITER_SEARCH_VARS = {
    "goal_metric": "ML Engineer role in Bangalore",
    "rate_budget": "10",
    "previous_outcomes": '{"contacted_handles": []}',
    "account_handle": "akash-lyric",
}

BRAND_SAFETY_VARS = {
    "user_brand_voice": "concise, peer-to-peer",
}


RENDER_CASES: list[tuple[str, dict]] = [
    ("goals/f07_linkedin_interview/leader", F07_LEADER_VARS),
    ("goals/f07_linkedin_interview/discoverer", F07_DISCOVERER_VARS),
    ("goals/f07_linkedin_interview/drafter", F07_DRAFTER_VARS),
    ("goals/f07_linkedin_interview/actor", F07_ACTOR_VARS),
    ("drafts/linkedin_connect_note", CONNECT_NOTE_VARS),
    ("drafts/linkedin_warmup_comment", WARMUP_COMMENT_VARS),
    ("drafts/linkedin_followup_dm_day4", DM_DAY4_VARS),
    ("drafts/linkedin_followup_dm_day8", DM_DAY8_VARS),
    ("drafts/linkedin_followup_dm_day14", DM_DAY14_VARS),
    ("reflect/weekly_report", WEEKLY_REPORT_VARS),
    ("reflect/learn", LEARN_VARS),
    ("discover/linkedin_recruiter_search", RECRUITER_SEARCH_VARS),
    ("system/guardrail_brand_safety", BRAND_SAFETY_VARS),
]


@pytest.mark.parametrize("prompt_id,vars_", RENDER_CASES)
def test_render_canonical_vars(prompt_id: str, vars_: dict) -> None:
    """render() with canonical variables produces non-empty string."""
    rendered, returned_id, version = render(prompt_id, **vars_)
    assert returned_id == prompt_id
    assert len(version) > 0
    assert len(rendered) > 20, f"Rendered body for {prompt_id} suspiciously short."


def test_render_substitutes_variables() -> None:
    """Variables are substituted in the rendered body."""
    rendered, _, _ = render(
        "goals/f07_linkedin_interview/leader", **F07_LEADER_VARS
    )
    # account_handle should appear substituted
    assert "akash-lyric" in rendered
    # The raw jinja2 tag should NOT appear
    assert "{{ account_handle }}" not in rendered


def test_render_missing_variable_raises_valueerror() -> None:
    """render() raises ValueError when a declared variable is missing."""
    incomplete_vars = {k: v for k, v in F07_LEADER_VARS.items() if k != "account_handle"}
    with pytest.raises(ValueError, match="missing required variables"):
        render("goals/f07_linkedin_interview/leader", **incomplete_vars)


def test_render_unknown_prompt_raises_keyerror() -> None:
    """render() raises KeyError for unknown prompt_id."""
    with pytest.raises(KeyError):
        render("goals/nonexistent/prompt")


def test_system_prompts_have_no_required_variables() -> None:
    """system/terse_agent and system/guardrail_toxicity declare no variables."""
    for prompt_id in ("system/terse_agent", "system/guardrail_toxicity"):
        rec = _REGISTRY[prompt_id]
        assert rec.variables == [], f"{prompt_id} should have no required variables."
        # Should render with no vars
        rendered, _, _ = render(prompt_id)
        assert len(rendered) > 10
