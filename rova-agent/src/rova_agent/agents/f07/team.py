"""
F-07 Agno Team builder.

`build_f07_team(user_id, run_id)` returns an agno.team.Team in coordinate mode
with 5 specialised agents:

  Leader      — reads goal state + preflight + memory; emits TacticList;
                selects which specialist handles the current tick.
  Discoverer  — calls search_recruiters + fetch_recruiter_profile;
                filters per playbook heuristics; persists candidates.
  Drafter     — calls draft_connection_note / draft_dm_sequence /
                draft_content_post; every output passes guard_output;
                enqueues via queue_for_approval.
  Actor       — when approved: executes via send_via_linkedin;
                records outcome via record_outcome.
  Reflector   — end-of-iteration: consumes observations + corrections;
                writes learning fragments via memory_write.

Per 11-agent-runtime.md §2:
- mode="coordinate": leader delegates to exactly one specialist per thought.
- session_id=str(run_id): Agno rehydrates from PostgresStorage on each call.
- share_member_interactions=True: leader sees member tool results.
- auto_upgrade_schema=False on storage (ADR-001 / issue #2548).

Per PRINCIPLES.md §6 (anti-verbosity):
- Leader emits max-1 tool call per thought.
- All agents use the terse_agent system prompt suffix.

Tool→Agent assignment (brief 22):
  Discoverer: search_recruiters, fetch_recruiter_profile, memory_read
  Drafter:    draft_connection_note, draft_dm_sequence, draft_content_post,
              guard_output, queue_for_approval, rate_limit_check, cost_budget_check
  Actor:      send_via_linkedin, record_outcome, cost_budget_check, rate_limit_check
  Reflector:  memory_read, memory_write, record_outcome
  Leader:     memory_read, cost_budget_check, rate_limit_check
              (leader's own tools for preflight re-check + memory pull)
"""

from __future__ import annotations

from uuid import UUID
from typing import Any

import structlog

logger = structlog.get_logger(__name__)

# ---------------------------------------------------------------------------
# Tool imports (brief 22)
# ---------------------------------------------------------------------------
# Each import is deferred to build time, not module load, so tests can patch
# individual tools without importing the full rova_agent.tools tree.

def _get_tools():
    from rova_agent.tools import (
        search_recruiters,
        fetch_recruiter_profile,
        draft_connection_note,
        draft_dm_sequence,
        draft_content_post,
        queue_for_approval,
        send_via_linkedin,
        record_outcome,
        memory_read,
        memory_write,
        cost_budget_check,
        rate_limit_check,
        guard_output,
    )
    return {
        "search_recruiters": search_recruiters,
        "fetch_recruiter_profile": fetch_recruiter_profile,
        "draft_connection_note": draft_connection_note,
        "draft_dm_sequence": draft_dm_sequence,
        "draft_content_post": draft_content_post,
        "queue_for_approval": queue_for_approval,
        "send_via_linkedin": send_via_linkedin,
        "record_outcome": record_outcome,
        "memory_read": memory_read,
        "memory_write": memory_write,
        "cost_budget_check": cost_budget_check,
        "rate_limit_check": rate_limit_check,
        "guard_output": guard_output,
    }


# ---------------------------------------------------------------------------
# Prompt loader (brief 23)
# ---------------------------------------------------------------------------

def _load_prompt(prompt_id: str) -> str:
    from rova_agent.prompts import get_prompt
    return get_prompt(prompt_id)


# ---------------------------------------------------------------------------
# Team builder
# ---------------------------------------------------------------------------

def build_f07_team(
    user_id: UUID | str,
    run_id: UUID | str,
    *,
    storage: Any | None = None,
    tools_override: dict[str, Any] | None = None,
) -> Any:
    """
    Build the F-07 Agno Team with all 5 agents registered.

    Args:
        user_id: Rova user UUID. Used as Agno user_id for session isolation.
        run_id:  Agent run UUID. Used as Agno session_id for rehydration.
        storage: Optional pre-built PostgresStorage. If None, fetched from
                 agno_runtime.get_team_storage(). Pass in tests to inject mocks.
        tools_override: Optional dict of tool_name → callable overrides.
                        Used in smoke tests to inject mock tools.

    Returns:
        agno.team.Team in coordinate mode.

    Raises:
        ImportError: If agno or rova_agent.tools are not installed.
    """
    try:
        from agno.agent import Agent  # type: ignore[import-untyped]
        from agno.team import Team    # type: ignore[import-untyped]
    except ImportError as exc:
        raise ImportError(
            f"agno must be installed (pip install agno): {exc}"
        ) from exc

    if storage is None:
        from rova_agent.agno_runtime import get_team_storage
        storage = get_team_storage()

    # Resolve tools (brief 22) — allow override for testing
    all_tools = _get_tools()
    if tools_override:
        all_tools.update(tools_override)

    # Load prompts (brief 23) — fail-open with empty string if prompt missing
    def _prompt(pid: str) -> str:
        try:
            return _load_prompt(pid)
        except KeyError:
            logger.warning("f07_team.prompt_missing", prompt_id=pid)
            return ""

    # Model selection: Gemini primary, OpenAI fallback
    import os
    model = None
    gemini_key = os.environ.get("GEMINI_API_KEY", "")
    if gemini_key and not gemini_key.startswith("REPLACE") and gemini_key != "your_gemini_api_key":
        try:
            from agno.models.google import Gemini  # type: ignore[import-untyped]
            model = Gemini(id="gemini-2.0-flash")
        except ImportError:
            logger.warning("f07_team.gemini_unavailable", reason="google-genai not installed")

    if model is None:
        openai_key = os.environ.get("OPENAI_API_KEY", "")
        if openai_key and openai_key.startswith("sk-"):
            from agno.models.openai import OpenAIChat  # type: ignore[import-untyped]
            model = OpenAIChat(id="gpt-4o-mini")
            logger.info("f07_team.model_fallback", model="gpt-4o-mini")
        else:
            raise RuntimeError(
                "No LLM configured. Set GEMINI_API_KEY (+ pip install google-genai) "
                "or OPENAI_API_KEY in rova-agent/.env"
            )

    # ── Leader ───────────────────────────────────────────────────────────────
    # Reads current goal state + preflight results + memory context.
    # Emits a TacticList (what to do this tick).
    # Selects which specialist to hand off to.
    # RULE: max-1 tool call per thought (terse-thought rule per PRINCIPLES §6).
    leader_instructions = _prompt("goals/f07_linkedin_interview/leader")

    # ── Discoverer ───────────────────────────────────────────────────────────
    # Calls search_recruiters + fetch_recruiter_profile.
    # Filters per playbook heuristics (§4: high-signal recruiter indicators).
    # Persists candidates via queue_for_approval.
    discoverer = Agent(
        name="Recruiter Discoverer",
        model=model,
        tools=[
            all_tools["search_recruiters"],
            all_tools["fetch_recruiter_profile"],
            all_tools["memory_read"],
            all_tools["cost_budget_check"],
            all_tools["rate_limit_check"],
        ],
        description=(
            "Finds LinkedIn recruiters and hiring managers that match the user's "
            "target role and companies using web search and profile scraping."
        ),
        instructions=_prompt("goals/f07_linkedin_interview/discoverer"),
        markdown=False,
    )

    # ── Drafter ──────────────────────────────────────────────────────────────
    # For each queued action, calls the appropriate draft_* tool.
    # Every output passes guard_output before enqueue.
    # Enqueues via queue_for_approval (deeplink for cold; direct for 1st-degree).
    drafter = Agent(
        name="Outreach Drafter",
        model=model,
        tools=[
            all_tools["draft_connection_note"],
            all_tools["draft_dm_sequence"],
            all_tools["draft_content_post"],
            all_tools["guard_output"],
            all_tools["queue_for_approval"],
            all_tools["memory_read"],
            all_tools["cost_budget_check"],
            all_tools["rate_limit_check"],
        ],
        description=(
            "Writes personalised connection notes (≤200 chars), warm-up comments, "
            "and follow-up DMs. Every draft passes guardrails before enqueueing."
        ),
        instructions=_prompt("goals/f07_linkedin_interview/drafter"),
        markdown=False,
    )

    # ── Actor ────────────────────────────────────────────────────────────────
    # When an approval event arrives, executes via send_via_linkedin.
    # Cold first-touch → deeplink (ADR-007 / decision-updates §1).
    # 1st-degree → real send via adapter.
    # Records outcome via record_outcome.
    actor = Agent(
        name="Action Executor",
        model=model,
        tools=[
            all_tools["send_via_linkedin"],
            all_tools["record_outcome"],
            all_tools["cost_budget_check"],
            all_tools["rate_limit_check"],
        ],
        description=(
            "Executes approved outreach actions. "
            "Cold first-touch: produces a deeplink for user to click manually. "
            "1st-degree connections: sends directly via LinkedIn adapter."
        ),
        instructions=_prompt("goals/f07_linkedin_interview/actor"),
        markdown=False,
    )

    # ── Reflector (Learner) ──────────────────────────────────────────────────
    # End-of-iteration: consumes this run's observations + user corrections.
    # Writes learning fragments via memory_write (brief 26).
    reflector = Agent(
        name="Run Reflector",
        model=model,
        tools=[
            all_tools["memory_read"],
            all_tools["memory_write"],
            all_tools["record_outcome"],
        ],
        description=(
            "Reflects on this tick's outcomes and corrections. "
            "Extracts 3-5 lessons and writes them to long-term memory."
        ),
        instructions=_prompt("goals/f07_linkedin_interview/discoverer"),  # reuse until f07.learner exists
        markdown=False,
    )

    # ── Team (coordinate mode) ───────────────────────────────────────────────
    team = Team(
        name="F07 LinkedIn Interview Team",
        mode="coordinate",
        model=model,
        members=[discoverer, drafter, actor, reflector],
        db=storage,
        session_id=str(run_id),
        user_id=str(user_id),
        share_member_interactions=True,
        description="Runs one tick of the F-07 LinkedIn interview goal loop.",
        instructions=leader_instructions,
        markdown=False,
    )

    logger.info(
        "f07_team.built",
        run_id=str(run_id),
        user_id=str(user_id),
        members=[m.name for m in team.members],
    )
    return team
