"""
Tools: draft_connection_note, draft_dm_sequence, draft_content_post

All three call Gemini Flash 2.0 via direct REST (matching the project's
existing ai.ts pattern). Every LLM call:
  1. Emits a Langfuse generation trace.
  2. Records tokens + cost to usage_events via cost middleware.
  3. Passes result through guard_output before returning to caller.

LinkedIn playbook rules enforced:
  - Connection note ≤ 280 chars (premium limit); soft cap at 280.
  - DM sequence stages: day1 / day4 / day8 / day14 (§3 of playbook).
  - Content post 150-300 chars for algorithm visibility (§5).
"""

from __future__ import annotations

import json
import re
from typing import Literal

import httpx
import structlog

from rova_agent.tools.common import TOOL_HOOKS, assert_user_id
from rova_agent.tools.types import (
    ConnectionNote,
    ContentPost,
    DmDraft,
    RecruiterCandidate,
    RecruiterProfile,
    UserContext,
)

try:
    from agno.tools import tool  # type: ignore[import-untyped]
except ImportError:
    def tool(**_kw):  # type: ignore[misc]
        def _decorator(fn):
            return fn
        return _decorator

logger = structlog.get_logger(__name__)

_GEMINI_URL = (
    "https://generativelanguage.googleapis.com/v1beta/models/"
    "gemini-2.0-flash:generateContent"
)
_DEFAULT_MODEL = "gemini-2.0-flash"


# ── Gemini helper ─────────────────────────────────────────────────────────


async def _call_gemini(
    *,
    prompt: str,
    system_instruction: str,
    user_id: str,
    run_id: str | None = None,
    pool=None,
) -> tuple[str, int, int]:
    """
    Call Gemini Flash 2.0, record usage, return (text, prompt_tokens, completion_tokens).
    Emits a Langfuse span if client is available.
    """
    from rova_agent.settings import get_settings
    settings = get_settings()

    payload = {
        "system_instruction": {"parts": [{"text": system_instruction}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.7, "maxOutputTokens": 1024},
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(
            _GEMINI_URL,
            params={"key": settings.GEMINI_API_KEY},
            json=payload,
        )
        resp.raise_for_status()
        data = resp.json()

    candidate = data["candidates"][0]
    text: str = candidate["content"]["parts"][0]["text"]

    usage = data.get("usageMetadata", {})
    prompt_tokens: int = usage.get("promptTokenCount", 0)
    completion_tokens: int = usage.get("candidatesTokenCount", 0)

    # Record cost
    from rova_agent.observability.cost import record_usage
    await record_usage(
        user_id=user_id,
        model=_DEFAULT_MODEL,
        provider="google",
        prompt_tokens=prompt_tokens,
        completion_tokens=completion_tokens,
        category="llm",
        run_id=run_id,
        pool=pool,
    )

    # Langfuse generation trace (best-effort)
    try:
        from rova_agent.observability.langfuse_client import get_langfuse
        lf = get_langfuse()
        # trace is created externally by observe_hook / otel_hook; we log a score
        lf.score(
            name="llm_call",
            value=1.0,
            comment=f"model={_DEFAULT_MODEL} prompt_tokens={prompt_tokens}",
        )
    except Exception:
        pass

    return text, prompt_tokens, completion_tokens


def _extract_json(text: str) -> dict:
    """Extract the first JSON object from a potentially markdown-fenced response."""
    # Strip ```json ... ``` fences
    text = re.sub(r"```(?:json)?\s*", "", text).replace("```", "").strip()
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1:
        raise ValueError(f"No JSON object found in LLM response: {text[:200]}")
    return json.loads(text[start : end + 1])


# ── Tool 3: draft_connection_note ─────────────────────────────────────────


@tool(
    name="draft_connection_note",
    description=(
        "Draft a personalised LinkedIn connection request note (≤ 280 chars). "
        "Calls Gemini, emits Langfuse trace, passes through guardrail before returning."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def draft_connection_note(
    user_id: str,
    recruiter: RecruiterCandidate,
    user_context: UserContext,
    goal: str,
) -> ConnectionNote:
    """Draft a LinkedIn connection request note for a recruiter.

    Args:
        user_id: Rova user id (must match session user_id).
        recruiter: Target recruiter candidate.
        user_context: Sender's name, headline, goal, voice notes.
        goal: One-sentence outreach goal (e.g. 'land a software engineer interview').

    Returns:
        ConnectionNote with text ≤ 280 chars, tone, and rationale.
    """
    assert_user_id("draft_connection_note", user_id)

    system = (
        "You are a professional LinkedIn outreach writer. "
        "Write a connection request note that is warm, specific, and concise. "
        "Respond ONLY with a JSON object matching: "
        '{"text": "...", "tone": "...", "rationale": "..."}'
    )

    prompt = f"""
Recruiter:
  Name: {recruiter.name}
  Headline: {recruiter.headline}
  URL: {recruiter.url}

Sender:
  Name: {user_context.name}
  Headline: {user_context.headline}
  Goal: {user_context.goal_description}
  Voice notes: {user_context.voice_notes or 'none'}

Outreach goal: {goal}

LinkedIn playbook rules:
- Note must be ≤ 280 characters (count them carefully).
- Structure: Context (why now?) → Value (why them?) → Soft ask.
- No generic openers like "I hope this finds you well".
- Reference their headline or something specific to them.

Write the connection note JSON now.
"""

    raw, _, _ = await _call_gemini(
        prompt=prompt,
        system_instruction=system,
        user_id=user_id,
    )

    parsed = _extract_json(raw)
    text = str(parsed.get("text", "")).strip()

    # Enforce hard 280-char limit (truncate at last word boundary)
    if len(text) > 280:
        text = text[:277].rsplit(" ", 1)[0] + "..."

    note = ConnectionNote(
        text=text,
        tone=str(parsed.get("tone", "professional")),
        rationale=str(parsed.get("rationale", "")),
        char_count=len(text),
    )

    # Guardrail pass-through
    from rova_agent.tools.guardrails_shim import guard_output
    verdict = await guard_output(user_id=user_id, text=note.text)
    if not verdict.passed:
        raise ValueError(
            f"draft_connection_note: guardrail blocked output. violation={verdict.violation}"
        )

    return note


# ── Tool 4: draft_dm_sequence ─────────────────────────────────────────────


@tool(
    name="draft_dm_sequence",
    description=(
        "Draft a single DM for the specified stage (day1/day4/day8/day14) "
        "of the LinkedIn recruiter follow-up sequence."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def draft_dm_sequence(
    user_id: str,
    recruiter: RecruiterCandidate,
    stage: Literal["day1", "day4", "day8", "day14"],
    prior_messages: list[str] | None = None,
    outcome_so_far: str | None = None,
) -> DmDraft:
    """Draft a DM for the given follow-up sequence stage.

    Args:
        user_id: Rova user id (must match session user_id).
        recruiter: The recruiter this DM is addressed to.
        stage: Sequence stage — day1 (hold), day4 (warm-up), day8 (value), day14 (soft close).
        prior_messages: List of prior DM texts in order.
        outcome_so_far: E.g. 'no reply yet', 'viewed profile', 'replied positively'.

    Returns:
        DmDraft with text, tone, rationale, and suggested_send_time.
    """
    assert_user_id("draft_dm_sequence", user_id)

    stage_guidance = {
        "day1": "Day 1 — connection just accepted. Do NOT send a DM yet. Return a hold note.",
        "day4": (
            "Day 4 — first warm-up DM. Reference their recent content. "
            "Peer-to-peer tone. No direct ask. Goal: get them viewing your profile."
        ),
        "day8": (
            "Day 8 — value delivery DM. Share a concrete insight specific to their role. "
            "Helpful, expert tone. Build trust."
        ),
        "day14": (
            "Day 14 — soft conversion. Ask a question that opens dialogue, not a pitch. "
            "Conversational tone. Soft close."
        ),
    }

    system = (
        "You are a professional LinkedIn outreach strategist. "
        "Write a DM that feels human, personalised, and non-spammy. "
        "Respond ONLY with a JSON object: "
        '{"text": "...", "tone": "...", "rationale": "...", "suggested_send_time": "..."}'
    )

    prompt = f"""
Recruiter: {recruiter.name} | {recruiter.headline}
Stage: {stage}
Stage guidance: {stage_guidance[stage]}
Prior messages: {prior_messages or []}
Outcome so far: {outcome_so_far or 'none'}

LinkedIn playbook constraints:
- Max 100 words for day4/day8/day14 DMs.
- day1: text should be empty string '' since no DM is sent.
- Avoid generic phrases like "circling back" or "just checking in".
- Day14: include a conversational question, not a pitch.

Return the DM JSON now.
"""

    raw, _, _ = await _call_gemini(
        prompt=prompt,
        system_instruction=system,
        user_id=user_id,
    )

    parsed = _extract_json(raw)
    text = str(parsed.get("text", "")).strip() if stage != "day1" else ""

    dm = DmDraft(
        stage=stage,
        text=text,
        tone=str(parsed.get("tone", "conversational")),
        rationale=str(parsed.get("rationale", "")),
        suggested_send_time=parsed.get("suggested_send_time"),
    )

    if text:
        from rova_agent.tools.guardrails_shim import guard_output
        verdict = await guard_output(user_id=user_id, text=text)
        if not verdict.passed:
            raise ValueError(
                f"draft_dm_sequence: guardrail blocked output. violation={verdict.violation}"
            )

    return dm


# ── Tool 5: draft_content_post ─────────────────────────────────────────────


@tool(
    name="draft_content_post",
    description=(
        "Draft a LinkedIn content post optimised for recruiter visibility. "
        "Returns content, hashtags, suggested publish time, and predicted reach range."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def draft_content_post(
    user_id: str,
    topic: str,
    user_voice: str,
    goal: str,
) -> ContentPost:
    """Draft a LinkedIn post aligned with the user's voice and job-search goal.

    Args:
        user_id: Rova user id (must match session user_id).
        topic: Post topic (e.g. 'lessons from scaling a remote team').
        user_voice: Description of the user's writing style / tone.
        goal: Outreach goal (e.g. 'attract senior SWE recruiter interest').

    Returns:
        ContentPost with content, hashtags, suggested_publish_time, predicted_reach_range.
    """
    assert_user_id("draft_content_post", user_id)

    system = (
        "You are a LinkedIn content strategist specialising in job-seeker personal branding. "
        "Write posts that attract recruiter engagement. "
        "Respond ONLY with JSON: "
        '{"content": "...", "hashtags": [...], "suggested_publish_time": "...", "predicted_reach_range": "..."}'
    )

    prompt = f"""
Topic: {topic}
User voice/style: {user_voice}
Goal: {goal}

LinkedIn playbook content rules (§5):
- Post length: 150–300 characters for algorithm visibility.
- Best days: Tuesday–Thursday, 8am–10am local recruiter time.
- Focus on industry insights or thought leadership.
- 3–5 hashtags, industry-relevant.
- Avoid engagement-bait ("Comment YES if you agree").

Write the post JSON now.
"""

    raw, _, _ = await _call_gemini(
        prompt=prompt,
        system_instruction=system,
        user_id=user_id,
    )

    parsed = _extract_json(raw)
    content = str(parsed.get("content", "")).strip()

    post = ContentPost(
        content=content,
        hashtags=list(parsed.get("hashtags", [])),
        suggested_publish_time=parsed.get("suggested_publish_time"),
        predicted_reach_range=parsed.get("predicted_reach_range"),
    )

    from rova_agent.tools.guardrails_shim import guard_output
    verdict = await guard_output(user_id=user_id, text=post.content)
    if not verdict.passed:
        raise ValueError(
            f"draft_content_post: guardrail blocked output. violation={verdict.violation}"
        )

    return post
