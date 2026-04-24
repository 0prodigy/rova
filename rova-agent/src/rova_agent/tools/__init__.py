"""
rova_agent.tools — Agno tool registry for all goal loops.

Usage:
    from rova_agent.tools import TOOLS
    agent = Agent(tools=TOOLS, ...)

Tool list:
  Search:
    search_recruiters         — Tavily LinkedIn-scoped recruiter search
    fetch_recruiter_profile   — Apify profile scraper (cached 24 h)

  Drafting (all pass through guardrail before return):
    draft_connection_note     — ≤280 char connection note via Gemini
    draft_dm_sequence         — DM for day1/day4/day8/day14 sequence
    draft_content_post        — LinkedIn post for recruiter visibility
    generate_post             — Generic social post for any platform + goal type

  Queue:
    queue_for_approval        — Insert approval_queue row; auto-approve if flagged
    send_via_linkedin         — Deeplink envelope (cold) or real send (1st-degree)

  Observations:
    record_outcome            — Write agent_observations row after an action

  Memory:
    memory_read               — pgvector similarity search over agent_memory_long
    memory_write              — Insert embedding into agent_memory_long

  Budgets:
    cost_budget_check         — Compare period spend to tier USD cap
    rate_limit_check          — Apply platform-safe cadence rules

  Guardrails:
    guard_output              — Detoxify local default; brief 28 replacement target
"""

from rova_agent.tools.search import search_recruiters, fetch_recruiter_profile
from rova_agent.tools.drafting import (
    draft_connection_note,
    draft_dm_sequence,
    draft_content_post,
)
from rova_agent.tools.generate_post import generate_post
from rova_agent.tools.queue import queue_for_approval, send_via_linkedin
from rova_agent.tools.questions import ask_user
from rova_agent.tools.observations import record_outcome
from rova_agent.tools.memory import memory_read, memory_write
from rova_agent.tools.budgets import cost_budget_check, rate_limit_check
from rova_agent.tools.guardrails_shim import guard_output
from rova_agent.tools.media import generate_media_asset, generate_post_visual

__all__ = [
    # Search
    "search_recruiters",
    "fetch_recruiter_profile",
    # Drafting
    "draft_connection_note",
    "draft_dm_sequence",
    "draft_content_post",
    "generate_post",
    # Queue
    "queue_for_approval",
    "send_via_linkedin",
    # HITL inbound question (Action Center)
    "ask_user",
    # Observations
    "record_outcome",
    # Memory
    "memory_read",
    "memory_write",
    # Budgets
    "cost_budget_check",
    "rate_limit_check",
    # Guardrails
    "guard_output",
    # Media (T-W5-03b)
    "generate_media_asset",
    "generate_post_visual",
    # Convenience list for Agent(tools=TOOLS)
    "TOOLS",
]

TOOLS = [
    search_recruiters,
    fetch_recruiter_profile,
    draft_connection_note,
    draft_dm_sequence,
    draft_content_post,
    generate_post,
    queue_for_approval,
    send_via_linkedin,
    ask_user,
    record_outcome,
    memory_read,
    memory_write,
    cost_budget_check,
    rate_limit_check,
    guard_output,
    generate_media_asset,
]
