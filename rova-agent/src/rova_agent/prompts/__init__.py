"""Rova versioned prompt library.

Usage::

    from rova_agent.prompts import get_prompt, render, build_agent

    body = get_prompt("goals/f07_linkedin_interview/leader")
    rendered, prompt_id, version = render(
        "goals/f07_linkedin_interview/leader",
        user_brand_voice="concise, peer-to-peer",
        goal_metric="1 interview in 30 days",
        weekly_progress="{}",
        rate_budget="70",
        cost_budget="5.00",
        previous_outcomes="{}",
        account_handle="akash-lyric",
    )
"""

from rova_agent.prompts.registry import get_prompt, render, build_agent  # noqa: F401

__all__ = ["get_prompt", "render", "build_agent"]
