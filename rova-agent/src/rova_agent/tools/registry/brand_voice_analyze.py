"""
rova_agent.tools.registry.brand_voice_analyze — derive a brand-voice profile.

Used by the `creator_setup` goal kind. Takes 1..N short voice samples (existing
posts, draft snippets, "how I sound") and returns a structured voice profile
suitable for `brand_voice_match` and `post_compose`.

Single LiteLLM rova-classify call, JSON-out. Falls back to a deterministic
empty-but-shaped profile on LLM failure rather than raising — the agent is
expected to surface partial results, never crash.
"""

from __future__ import annotations

import json
import re
from typing import Any, Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

from rova_agent.llm import llm_chat  # patched in tests

logger = structlog.get_logger(__name__)

SCHEMA_VERSION = "v1"


class BrandVoiceAnalyzeArgs(BaseModel):
    samples: list[str] = Field(
        ...,
        description="Brand-voice samples (existing posts, snippets). 1..20 strings.",
        min_length=1,
        max_length=20,
    )
    name: str = Field(
        default="default",
        description="Profile name (UNIQUE per user) — used by callers to upsert.",
    )


def _extract_json(s: str) -> dict[str, Any]:
    s = (s or "").strip()
    s = re.sub(r"^```(?:json)?\s*", "", s)
    s = re.sub(r"\s*```\s*$", "", s)
    try:
        obj = json.loads(s)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass
    first, last = s.find("{"), s.rfind("}")
    if first != -1 and last > first:
        try:
            obj = json.loads(s[first : last + 1])
            if isinstance(obj, dict):
                return obj
        except Exception:
            pass
    raise ValueError("LLM did not return a JSON object")


_SYS = (
    "You are a brand-voice analyst. Given 1..N short writing samples from a single "
    "creator, infer their voice profile. Return ONLY a JSON object, no markdown:\n"
    '{"tone": str, "register": str, "signature_phrases": [str], '
    '"banned_phrases": [str], "persona_examples": [str], "rationale": str}\n'
    "Rules: tone ≤ 80 chars, register ≤ 80 chars, signature_phrases 0..8, "
    "banned_phrases 0..8 (clichés to avoid based on what the samples DON'T sound "
    "like), persona_examples is the cleanest 1..3 input samples verbatim, "
    "rationale ≤ 240 chars."
)


class Tool(BaseTool):
    """Analyze brand-voice samples → structured voice profile dict."""

    name: str = "brand_voice_analyze"
    description: str = (
        "Derive a brand-voice profile (tone, register, signature/banned phrases, "
        "persona examples) from 1..N writing samples. Single LLM call."
    )
    args_schema: Type[BaseModel] = BrandVoiceAnalyzeArgs
    category: str = "registry"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> Any:  # type: ignore[override]
        raise NotImplementedError("async-only")

    async def _arun(  # type: ignore[override]
        self,
        samples: list[str],
        name: str = "default",
        *,
        run_id: str = "brand-voice-analyze-anon",
        user_id: str = "brand-voice-analyze-anon",
        **kwargs: Any,
    ) -> dict[str, Any]:
        joined = "\n\n---\n\n".join(s.strip() for s in samples if s and s.strip())[:8000]
        if not joined:
            return {
                "schema_version": SCHEMA_VERSION,
                "ok": False,
                "name": name,
                "profile": {
                    "tone": "",
                    "register": "",
                    "signature_phrases": [],
                    "banned_phrases": [],
                    "persona_examples": [],
                    "rationale": "no usable samples",
                },
            }

        try:
            content = await llm_chat(
                run_id=run_id,
                user_id=user_id,
                role="rova-classify",
                messages=[
                    {"role": "system", "content": _SYS},
                    {"role": "user", "content": f"SAMPLES:\n{joined}"},
                ],
                max_tokens=900,
                temperature=0.2,
            )
        except Exception as exc:
            logger.warning("brand_voice_analyze.llm_failed", error=str(exc))
            return {
                "schema_version": SCHEMA_VERSION,
                "ok": False,
                "name": name,
                "profile": {
                    "tone": "",
                    "register": "",
                    "signature_phrases": [],
                    "banned_phrases": [],
                    "persona_examples": samples[:3],
                    "rationale": f"llm fallback: {exc}",
                },
            }

        try:
            parsed = _extract_json(content)
        except Exception as exc:
            logger.warning("brand_voice_analyze.malformed_json", error=str(exc))
            return {
                "schema_version": SCHEMA_VERSION,
                "ok": False,
                "name": name,
                "profile": {
                    "tone": "",
                    "register": "",
                    "signature_phrases": [],
                    "banned_phrases": [],
                    "persona_examples": samples[:3],
                    "rationale": f"malformed llm json: {exc}",
                },
            }

        # Coerce shape
        def _slist(v: Any, cap: int) -> list[str]:
            if not isinstance(v, list):
                return []
            return [str(x).strip() for x in v if isinstance(x, str) and x.strip()][:cap]

        profile = {
            "tone": str(parsed.get("tone", ""))[:80],
            "register": str(parsed.get("register", ""))[:80],
            "signature_phrases": _slist(parsed.get("signature_phrases"), 8),
            "banned_phrases": _slist(parsed.get("banned_phrases"), 8),
            "persona_examples": _slist(parsed.get("persona_examples"), 3) or samples[:3],
            "rationale": str(parsed.get("rationale", ""))[:240],
        }
        return {
            "schema_version": SCHEMA_VERSION,
            "ok": True,
            "name": name,
            "profile": profile,
        }


__all__ = ["Tool", "BrandVoiceAnalyzeArgs"]
