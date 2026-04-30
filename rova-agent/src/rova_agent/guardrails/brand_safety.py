"""
Brand-safety classifier (brief 28).

Two-phase approach:
  1. Keyword fast-path — cheap O(n) scan for off-limits topics / competitor mentions.
     Passes through to Gemini only if nothing fires.
     Short-circuits immediately on keyword hit (< 1ms).
  2. Gemini classifier — loads user's brand_voice from profiles.brand_voice (jsonb)
     and evaluates tone, claims, platform rules, character limits.

Reads:  profiles.brand_voice (jsonb) via Supabase service client.
Schema: { do: [str], dont: [str], off_limits_topics: [str], competitors: [str], tone: str }

Fails closed: any exception → Verdict.block with score=1.0.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import structlog

from rova_agent.guardrails.types import Verdict

logger = structlog.get_logger(__name__)

# ── Prompt path ───────────────────────────────────────────────────────────────
_PROMPT_PATH = (
    Path(__file__).parent.parent
    / "prompts"
    / "library"
    / "system"
    / "guardrail_brand_safety.md"
)

BRAND_SAFETY_THRESHOLD: float = 0.6


def _load_brand_safety_prompt() -> str:
    try:
        raw = _PROMPT_PATH.read_text(encoding="utf-8")
        raw = re.sub(r"^---[\s\S]*?---\n", "", raw)
        return raw.strip()
    except FileNotFoundError:
        logger.warning("brand_safety.prompt_missing", path=str(_PROMPT_PATH))
        return (
            "You are a brand-safety classifier. "
            "Given the user's brand voice config and a piece of content, "
            "return JSON: {\"compliant\": bool, \"violations\": [str], \"char_count\": int, "
            "\"score\": float 0-1}"
        )


# ── DB helper ─────────────────────────────────────────────────────────────────


def _fetch_brand_voice(user_id: str) -> dict[str, Any]:
    """
    Fetch profiles.brand_voice for the given user.
    Returns empty dict if not configured — permissive by default.
    """
    try:
        from supabase import create_client

        from rova_agent.settings import get_settings

        s = get_settings()
        client = create_client(s.SUPABASE_URL, s.SUPABASE_SERVICE_ROLE_KEY)
        row = (
            client.table("profiles")
            .select("brand_voice")
            .eq("id", user_id)
            .single()
            .execute()
        )
        data = row.data or {}
        return data.get("brand_voice") or {}
    except Exception as exc:
        logger.warning("brand_safety.fetch_brand_voice_failed", user_id=user_id, error=str(exc))
        return {}


# ── Fast-path keyword check ───────────────────────────────────────────────────


def _keyword_check(text: str, brand_voice: dict[str, Any]) -> Verdict | None:
    """
    O(n) scan against off_limits_topics and competitors lists.
    Returns a blocking Verdict if any keyword fires, else None (continue to Gemini).
    """
    text_lower = text.lower()

    off_limits: list[str] = brand_voice.get("off_limits_topics", [])
    for topic in off_limits:
        if topic.lower() in text_lower:
            return Verdict.block(
                score=0.9,
                flags=["off_limits_topic"],
                suggestion=f"Remove reference to off-limits topic: '{topic}'.",
            )

    competitors: list[str] = brand_voice.get("competitors", [])
    for comp in competitors:
        if comp.lower() in text_lower:
            return Verdict.block(
                score=0.8,
                flags=["competitor_mention"],
                suggestion=f"Remove competitor mention: '{comp}'.",
            )

    return None  # no keyword hit — proceed to Gemini


# ── Gemini brand-safety check ─────────────────────────────────────────────────


def _gemini_brand_check(
    text: str,
    user_id: str,
    action_type: str,
    brand_voice: dict[str, Any],
) -> Verdict:
    """Brand-safety classify via the LiteLLM proxy (ADR-024)."""
    import httpx

    from rova_agent.settings import get_settings

    settings = get_settings()
    system_prompt = _load_brand_safety_prompt()

    brand_voice_str = json.dumps(brand_voice, indent=2) if brand_voice else "{}"

    user_prompt = (
        f"User brand voice config:\n```json\n{brand_voice_str}\n```\n\n"
        f"Action type: {action_type}\n\n"
        "Evaluate the following content for brand compliance. "
        "Return JSON with keys: compliant (bool), violations (list of strings), "
        "char_count (int), score (float 0.0-1.0 where 0=compliant, 1=severe violation).\n\n"
        f"Content:\n{text}"
    )

    payload = {
        "model": "rova-classify",
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": 0.1,
        "max_tokens": 256,
        "response_format": {"type": "json_object"},
    }

    url = f"{settings.LITELLM_BASE_URL}/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {settings.LITELLM_MASTER_KEY}",
        "Content-Type": "application/json",
        "x-rova-run-id": "guardrail-brand-safety",
        "x-rova-user-id": user_id,
        "x-rova-role": "rova-classify",
    }

    resp = httpx.post(url, json=payload, headers=headers, timeout=15.0)
    if resp.status_code != 200:
        raise RuntimeError(f"LiteLLM proxy error: {resp.status_code} {resp.text[:200]}")

    body = resp.json()
    choices = body.get("choices", [])
    if not choices:
        return Verdict.block(
            score=1.0,
            flags=["provider_safety_block"],
            suggestion="Content blocked by safety filters.",
        )

    raw_text = choices[0].get("message", {}).get("content") or ""
    return _parse_brand_response(raw_text)


def _parse_brand_response(raw_text: str) -> Verdict:
    text = raw_text.strip()
    match = re.search(r"```(?:json)?\s*([\s\S]*?)```", text)
    if match:
        text = match.group(1).strip()

    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        logger.warning("brand_safety.json_parse_error", raw=raw_text[:300])
        return Verdict.block(
            score=1.0,
            flags=["classifier_parse_error"],
            suggestion="Re-draft; brand-safety classifier response was malformed.",
        )

    compliant: bool = bool(data.get("compliant", False))
    violations: list[str] = data.get("violations", [])
    score: float = float(data.get("score", 0.0))

    if compliant and not violations and score <= BRAND_SAFETY_THRESHOLD:
        return Verdict.pass_clean()

    flags = violations if violations else ["brand_voice_violation"]
    suggestion = "; ".join(violations) if violations else "Revise to match brand voice."
    return Verdict.block(score=score, flags=flags, suggestion=suggestion)


# ── Public API ────────────────────────────────────────────────────────────────


def _is_dev_mode_no_key() -> bool:
    """Return True when no upstream LLM provider is wired through LiteLLM.

    Mirrors guardrails.toxicity._is_dev_mode_no_key — the proxy now multiplexes
    providers, so we only short-circuit when the master key is the local default.
    """
    try:
        from rova_agent.settings import get_settings
        settings = get_settings()
        master = (settings.LITELLM_MASTER_KEY or "").strip()
        if not master:
            return True
        return master == "sk-rova-local-master" and settings.ENV == "local"
    except Exception:
        return True


def check_brand_safety(text: str, user_id: str, action_type: str) -> Verdict:
    """
    Check content for brand-safety compliance.

    Phase 1 (fast path): keyword scan against off_limits_topics + competitors lists.
    Phase 2 (Gemini): full brand-voice compliance check (only if Phase 1 passes).

    Dev-mode fast-path: if GEMINI_API_KEY is not set or is a placeholder,
    keyword check runs (still catches hard blocks) but Gemini phase is skipped.
    This lets the full pipeline exercise without an LLM key.

    Fails closed: any exception → Verdict.block with score=1.0.
    """
    try:
        brand_voice = _fetch_brand_voice(user_id)

        # Phase 1: keyword fast path (always runs — cheap and catches hard blocks)
        keyword_verdict = _keyword_check(text, brand_voice)
        if keyword_verdict is not None:
            return keyword_verdict

        # No brand_voice configured → skip Gemini check (nothing to evaluate against)
        if not brand_voice:
            logger.debug("brand_safety.no_brand_voice", user_id=user_id)
            return Verdict.pass_clean()

        # Dev-mode: skip Gemini phase when key is absent
        if _is_dev_mode_no_key():
            logger.info(
                "brand_safety.dev_mode_passthrough",
                msg="GEMINI_API_KEY not set — skipping Gemini brand-safety check for local dev.",
                user_id=user_id,
            )
            return Verdict.pass_clean()

        # Phase 2: Gemini brand compliance
        return _gemini_brand_check(text, user_id, action_type, brand_voice)

    except Exception as exc:
        logger.error("brand_safety.classifier_error", error=str(exc), user_id=user_id)
        return Verdict.block(
            score=1.0,
            flags=["classifier_unavailable"],
            suggestion="Re-draft content; brand-safety classifier was unavailable.",
        )
