"""
rova_agent.tools.registry.brand_voice_match — score draft-vs-brand-voice fit.

Deterministic blend (no embeddings hard-required, but uses signature/banned
lexicons that the brand-voice profile carries):

  60%  signature_phrase_coverage  — fraction of signature phrases hit
  20%  banned_phrase_penalty      — 0..1 inverse of banned hits (cap 1)
  20%  llm_voice_match            — single rova-classify call: returns 0..100,
                                    coerced + averaged into the blend

Returns:
  {schema_version, score (0..100), signature_hits, banned_hits, rationale, ok}

Never raises on user-input errors; on LLM failure falls back to the lexical
blend (still emits a score).
"""

from __future__ import annotations

import re
from typing import Any, Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

from rova_agent.llm import llm_chat  # patched in tests

logger = structlog.get_logger(__name__)

SCHEMA_VERSION = "v1"


class BrandVoiceMatchArgs(BaseModel):
    draft: str = Field(..., description="Post draft body to score.")
    brand_voice: dict[str, Any] = Field(
        ...,
        description=(
            "Voice profile: {tone, register, signature_phrases[], banned_phrases[]}."
        ),
    )


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").lower()).strip()


def _hits(haystack: str, needles: list[str]) -> list[str]:
    h = _norm(haystack)
    return [n for n in needles if n and _norm(n) in h]


async def _llm_voice_score(
    *, draft: str, voice: dict[str, Any], run_id: str, user_id: str
) -> tuple[int, str]:
    """Return (0..100, rationale). On failure: (50, 'fallback')."""
    sig = ", ".join((voice.get("signature_phrases") or [])[:8])
    examples = "\n---\n".join((voice.get("persona_examples") or [])[:2])[:1500]
    sys_prompt = (
        "You are a social-content QA reviewer. Score how well the DRAFT matches "
        "the user's brand voice (tone, register, vocabulary). Return ONLY a "
        'single JSON object: {"score": 0..100, "rationale": str}. Be terse.'
    )
    user_prompt = (
        f"VOICE TONE: {voice.get('tone', 'unspecified')}\n"
        f"VOICE REGISTER: {voice.get('register', 'unspecified')}\n"
        + (f"SIGNATURE PHRASES: {sig}\n" if sig else "")
        + (f"USER EXAMPLES:\n{examples}\n" if examples else "")
        + f"\nDRAFT:\n{draft[:4000]}"
    )
    try:
        content = await llm_chat(
            run_id=run_id,
            user_id=user_id,
            role="rova-classify",
            messages=[
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": user_prompt},
            ],
            max_tokens=240,
            temperature=0.0,
        )
    except Exception as exc:
        logger.warning("brand_voice_match.llm_failed", error=str(exc))
        return 50, f"llm fallback ({exc})"
    # Loose JSON extraction
    import json
    s = (content or "").strip()
    s = re.sub(r"^```(?:json)?\s*", "", s)
    s = re.sub(r"\s*```\s*$", "", s)
    try:
        obj = json.loads(s)
    except Exception:
        first, last = s.find("{"), s.rfind("}")
        if first != -1 and last > first:
            try:
                obj = json.loads(s[first : last + 1])
            except Exception:
                obj = None
        else:
            obj = None
    if not isinstance(obj, dict):
        return 50, "malformed llm response"
    raw = obj.get("score", 50)
    try:
        score = max(0, min(100, int(round(float(raw)))))
    except Exception:
        score = 50
    rationale = obj.get("rationale") if isinstance(obj.get("rationale"), str) else ""
    return score, rationale


class Tool(BaseTool):
    """Score a draft against a saved brand-voice profile (0..100)."""

    name: str = "brand_voice_match"
    description: str = "Score how on-brand a post draft is vs. a saved voice profile."
    args_schema: Type[BaseModel] = BrandVoiceMatchArgs
    category: str = "registry"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> Any:  # type: ignore[override]
        raise NotImplementedError("async-only")

    async def _arun(  # type: ignore[override]
        self,
        draft: str,
        brand_voice: dict[str, Any],
        *,
        run_id: str = "brand-voice-anon",
        user_id: str = "brand-voice-anon",
        **kwargs: Any,
    ) -> dict[str, Any]:
        sig_phrases = brand_voice.get("signature_phrases") or []
        banned_phrases = brand_voice.get("banned_phrases") or []

        sig_hit = _hits(draft, sig_phrases) if isinstance(sig_phrases, list) else []
        banned_hit = _hits(draft, banned_phrases) if isinstance(banned_phrases, list) else []

        sig_cov = (len(sig_hit) / len(sig_phrases)) if sig_phrases else 0.5  # neutral when none
        banned_pen = max(0.0, 1.0 - min(1.0, len(banned_hit) / 3.0))

        llm_score, rationale = await _llm_voice_score(
            draft=draft, voice=brand_voice, run_id=run_id, user_id=user_id
        )
        llm_norm = llm_score / 100.0

        blended = (0.6 * sig_cov + 0.2 * banned_pen + 0.2 * llm_norm) * 100.0
        score = max(0, min(100, int(round(blended))))

        return {
            "schema_version": SCHEMA_VERSION,
            "score": score,
            "signature_hits": sig_hit,
            "banned_hits": banned_hit,
            "llm_subscore": llm_score,
            "rationale": rationale or f"signature_cov={sig_cov:.2f} banned_pen={banned_pen:.2f}",
            "ok": True,
        }


__all__ = ["Tool", "BrandVoiceMatchArgs"]
