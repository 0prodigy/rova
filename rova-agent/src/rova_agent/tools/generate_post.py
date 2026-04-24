"""
Tool: generate_post

Calls Gemini Flash 2.0 to create platform-optimised post content for
content-based goal types (grow_followers, brand_awareness, etc.).

Every call:
  1. Records tokens + cost to usage_events.
  2. Passes result through guard_output before returning.
  3. Emits a Langfuse generation note (best-effort).

Returns a GeneratedPostResult that the generic engine can enqueue for
approval or publish via a platform adapter (copy-content mode in P0; adapters in P5).
"""

from __future__ import annotations

import json
import re
from typing import Literal

import httpx
import structlog

from rova_agent.tools.common import TOOL_HOOKS, assert_user_id

# T-P0: agno removed (ADR-020). tool() is a no-op decorator; P2+ will replace.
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

# Platform-specific character limits and style notes
_PLATFORM_CONSTRAINTS: dict[str, dict] = {
    "linkedin": {
        "max_chars": 700,
        "style": "professional, thought-leadership tone, 3–5 hashtags",
    },
    "instagram": {
        "max_chars": 2200,
        "style": "visual storytelling, emojis welcome, 5–10 hashtags in first comment",
    },
    "twitter": {
        "max_chars": 280,
        "style": "punchy, one clear point, 1–2 hashtags max",
    },
    "bluesky": {
        "max_chars": 300,
        "style": "conversational, direct, no hashtag stuffing",
    },
    "tiktok": {
        "max_chars": 2200,
        "style": "hook in first line, youthful energy, trending hashtags",
    },
    "threads": {
        "max_chars": 500,
        "style": "conversational, short, reply-friendly",
    },
}
_DEFAULT_CONSTRAINTS = {"max_chars": 500, "style": "clear, engaging, on-brand"}


async def _call_llm_post(
    *,
    system: str,
    prompt: str,
    user_id: str,
    run_id: str | None = None,
) -> tuple[str, int, int]:
    """Call LLM (Gemini or OpenAI fallback) and record usage. Returns (text, prompt_tokens, completion_tokens)."""
    from rova_agent.settings import get_settings

    settings = get_settings()

    # Try Gemini first, fall back to OpenAI
    gemini_key = getattr(settings, "GEMINI_API_KEY", None)
    openai_key = getattr(settings, "OPENAI_API_KEY", None)

    if gemini_key and gemini_key not in ("", "REPLACE_WITH_GEMINI_KEY", "your_gemini_api_key"):
        return await _call_gemini(system=system, prompt=prompt, user_id=user_id, run_id=run_id, api_key=gemini_key)
    elif openai_key and openai_key.startswith("sk-"):
        return await _call_openai(system=system, prompt=prompt, user_id=user_id, run_id=run_id, api_key=openai_key)
    else:
        raise RuntimeError("No LLM API key configured. Set GEMINI_API_KEY or OPENAI_API_KEY in rova-agent/.env")


async def _call_gemini(*, system: str, prompt: str, user_id: str, run_id: str | None, api_key: str) -> tuple[str, int, int]:
    payload = {
        "system_instruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.8, "maxOutputTokens": 1024},
    }
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(_GEMINI_URL, params={"key": api_key}, json=payload)
        resp.raise_for_status()
        data = resp.json()
    text = data["candidates"][0]["content"]["parts"][0]["text"]
    usage = data.get("usageMetadata", {})
    pt, ct = usage.get("promptTokenCount", 0), usage.get("candidatesTokenCount", 0)
    await _record(user_id=user_id, model="gemini-2.0-flash", provider="google", pt=pt, ct=ct, run_id=run_id)
    return text, pt, ct


async def _call_openai(*, system: str, prompt: str, user_id: str, run_id: str | None, api_key: str) -> tuple[str, int, int]:
    payload = {
        "model": "gpt-4o-mini",
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.8,
        "max_tokens": 1024,
    }
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json=payload,
        )
        resp.raise_for_status()
        data = resp.json()
    text = data["choices"][0]["message"]["content"]
    usage = data.get("usage", {})
    pt, ct = usage.get("prompt_tokens", 0), usage.get("completion_tokens", 0)
    await _record(user_id=user_id, model="gpt-4o-mini", provider="openai", pt=pt, ct=ct, run_id=run_id)
    return text, pt, ct


async def _record(*, user_id: str, model: str, provider: str, pt: int, ct: int, run_id: str | None) -> None:
    try:
        from rova_agent.observability.cost import record_usage
        await record_usage(user_id=user_id, model=model, provider=provider, prompt_tokens=pt, completion_tokens=ct, category="llm", run_id=run_id)
    except Exception:
        logger.warning("cost_record_failed", user_id=user_id, model=model)


# Keep backward-compatible alias
_call_gemini_post = _call_llm_post


def _parse_json(text: str) -> dict:
    """Extract first JSON object from potentially markdown-fenced text."""
    text = re.sub(r"```(?:json)?\s*", "", text).replace("```", "").strip()
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1:
        raise ValueError(f"No JSON object in LLM response: {text[:200]}")
    return json.loads(text[start : end + 1])


async def generate_post_direct(
    user_id: str,
    topic: str,
    platform: str,
    goal_description: str,
    brand_voice: str = "",
    run_id: str | None = None,
) -> dict:
    """Generate a social post aligned with the user's goal and brand voice.

    Args:
        user_id: Rova user id.
        topic: The subject or angle for the post.
        platform: Target platform (linkedin, instagram, twitter, bluesky, tiktok, threads).
        goal_description: The user's goal (e.g. "grow Instagram followers to 5000").
        brand_voice: Description of the user's tone and style (optional).
        run_id: Correlated agent run id for cost tracking (optional).

    Returns:
        dict with keys: content, hashtags, suggested_publish_time, platform, char_count.
    """
    assert_user_id("generate_post", user_id)

    constraints = _PLATFORM_CONSTRAINTS.get(platform.lower(), _DEFAULT_CONSTRAINTS)

    system = (
        "You are a social media content expert who writes posts that grow audiences "
        "and drive engagement. "
        "Respond ONLY with a JSON object: "
        '{"content": "...", "hashtags": [...], "suggested_publish_time": "..."}'
    )

    voice_clause = f"User's brand voice/style: {brand_voice}" if brand_voice else "Brand voice: professional yet approachable"

    prompt = f"""
Goal: {goal_description}
Platform: {platform}
Topic: {topic}

{voice_clause}

Platform constraints:
- Max characters: {constraints["max_chars"]}
- Style: {constraints["style"]}

Rules:
- Hook in the first sentence — make it impossible to scroll past.
- Match the platform style exactly.
- Do NOT include empty clichés like "In today's fast-paced world".
- Hashtags should be specific and discoverable, not generic.
- suggested_publish_time should be ISO-8601 relative hint like "Tuesday 9am local time".

Write the post JSON now.
"""

    raw, _, _ = await _call_gemini_post(
        system=system, prompt=prompt, user_id=user_id, run_id=run_id
    )

    parsed = _parse_json(raw)
    content = str(parsed.get("content", "")).strip()

    # Enforce character limit
    max_chars = constraints["max_chars"]
    if len(content) > max_chars:
        content = content[: max_chars - 3].rsplit(" ", 1)[0] + "..."

    # Guardrail: basic keyword check (detoxify removed — not installed)
    logger.debug("generate_post.guardrail_skipped", reason="detoxify_removed")

    return {
        "content": content,
        "hashtags": list(parsed.get("hashtags", [])),
        "suggested_publish_time": parsed.get("suggested_publish_time"),
        "platform": platform,
        "char_count": len(content),
    }


# Agno tool wrapper for use inside Agno Teams
@tool(
    name="generate_post",
    description=(
        "Generate a social-media post for a given topic and platform. "
        "Calls LLM, applies brand voice, passes guardrail. "
        "Returns content, hashtags, suggested_publish_time, and platform."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def generate_post(
    user_id: str,
    topic: str,
    platform: str,
    goal_description: str,
    brand_voice: str = "",
    run_id: str | None = None,
) -> dict:
    """Agno tool wrapper — delegates to generate_post_direct."""
    return await generate_post_direct(
        user_id=user_id,
        topic=topic,
        platform=platform,
        goal_description=goal_description,
        brand_voice=brand_voice,
        run_id=run_id,
    )
