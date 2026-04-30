"""
rova_agent.tools.registry.post_compose — generate platform-tailored post drafts.

Given {topic, platforms[], brand_voice}, produce one body per platform plus a
per-platform asset spec. Bodies are sized against `platform_constraints`
(real public limits seeded in migration 037) so the composer's per-platform
preview never has to truncate.

Egress: LiteLLM only via rova_agent.llm.llm_chat. Never raises on user-input
errors; on LLM/output failures returns a structured error payload so the
caller (the LangGraph executor) can decide whether to retry or surface the
loud-fail card per ADR-031.
"""

from __future__ import annotations

import json
import re
from typing import Any, ClassVar, Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

from rova_agent.llm import llm_chat  # patched in tests

logger = structlog.get_logger(__name__)

SCHEMA_VERSION = "v1"

# Real public character caps. Mirrored from migration 037
# `platform_constraints` so the tool can shape prompts even before a DB read.
PLATFORM_CAPS: dict[str, dict[str, int | list[str]]] = {
    "linkedin":  {"caption_max": 3000,  "hashtag_max": 30, "tone": "professional, narrative, paragraphs ok"},
    "x":         {"caption_max": 280,   "hashtag_max": 10, "tone": "tight, punchy, hook-first"},
    "instagram": {"caption_max": 2200,  "hashtag_max": 30, "tone": "warm, visual-first, hashtag block at end"},
    "tiktok":    {"caption_max": 2200,  "hashtag_max": 8,  "tone": "hook in first line, conversational"},
    "threads":   {"caption_max": 500,   "hashtag_max": 0,  "tone": "casual, conversational, no hashtag pile"},
    "youtube":   {"caption_max": 5000,  "hashtag_max": 15, "tone": "structured description with sections + timestamps"},
    "bluesky":   {"caption_max": 300,   "hashtag_max": 5,  "tone": "indie-web, low-key"},
    "reddit":    {"caption_max": 40000, "hashtag_max": 0,  "tone": "long-form, subreddit-aware, no hashtags"},
}


class PostComposeArgs(BaseModel):
    topic: str = Field(..., description="What the post is about (1–2 sentences).")
    platforms: list[str] = Field(
        ...,
        description="Target platforms; each must be a key of PLATFORM_CAPS.",
        min_length=1,
    )
    brand_voice: dict[str, Any] = Field(
        default_factory=dict,
        description=(
            "Voice profile object: {tone, register, signature_phrases[], "
            "banned_phrases[], persona_examples[]}. Empty dict = generic voice."
        ),
    )
    cta: str | None = Field(default=None, description="Optional call-to-action.")


def _system_prompt(platform: str, voice: dict[str, Any]) -> str:
    caps = PLATFORM_CAPS[platform]
    sig = ", ".join(voice.get("signature_phrases", []) or [])[:400]
    banned = ", ".join(voice.get("banned_phrases", []) or [])[:400]
    examples = "\n---\n".join((voice.get("persona_examples") or [])[:3])[:1500]
    return (
        f"You are a senior social copywriter drafting a post for {platform}.\n"
        f"HARD LIMITS: caption ≤{caps['caption_max']} chars, "
        f"hashtags ≤{caps['hashtag_max']}.\n"
        f"PLATFORM TONE: {caps['tone']}.\n"
        f"VOICE TONE: {voice.get('tone', 'authentic, specific, concrete')}\n"
        f"VOICE REGISTER: {voice.get('register', 'first-person, plain English')}\n"
        + (f"SIGNATURE PHRASES (use sparingly): {sig}\n" if sig else "")
        + (f"BANNED PHRASES (do not use): {banned}\n" if banned else "")
        + (f"USER VOICE EXAMPLES:\n{examples}\n" if examples else "")
        + "Return ONLY a single JSON object, no markdown:\n"
        + '{"body": str, "hashtags": [str], "asset_spec": {"type":"image|video|none","prompt":str|null,"aspect":"1:1|9:16|16:9|4:5|1.91:1"}}\n'
        + "Body must be ≤ caption_max. Hashtags must be ≤ hashtag_max. "
        + "If platform tone forbids hashtags (threads, reddit), return [].\n"
        + "Asset prompt is a single image/video gen prompt; null if text-only is best."
    )


def _extract_json(s: str) -> dict[str, Any]:
    s = (s or "").strip()
    if s.startswith("```"):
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


def _enforce_caps(payload: dict[str, Any], platform: str) -> dict[str, Any]:
    caps = PLATFORM_CAPS[platform]
    body = payload.get("body") or ""
    if isinstance(body, str) and len(body) > int(caps["caption_max"]):
        body = body[: int(caps["caption_max"])].rstrip() + "…"
    tags = payload.get("hashtags") or []
    if isinstance(tags, list):
        tags = [t for t in tags if isinstance(t, str) and t.strip()][: int(caps["hashtag_max"])]
    else:
        tags = []
    asset = payload.get("asset_spec") or {"type": "none", "prompt": None, "aspect": "1:1"}
    if not isinstance(asset, dict):
        asset = {"type": "none", "prompt": None, "aspect": "1:1"}
    return {"body": body, "hashtags": tags, "asset_spec": asset}


class Tool(BaseTool):
    """Generate a post draft per requested platform from a topic + brand voice."""

    name: str = "post_compose"
    description: str = (
        "Generate a per-platform post draft from a topic + brand voice. "
        "Returns a dict keyed by platform with {body, hashtags, asset_spec}."
    )
    args_schema: Type[BaseModel] = PostComposeArgs
    category: str = "registry"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> Any:  # type: ignore[override]
        raise NotImplementedError("async-only")

    async def _arun(  # type: ignore[override]
        self,
        topic: str,
        platforms: list[str],
        brand_voice: dict[str, Any] | None = None,
        cta: str | None = None,
        *,
        run_id: str = "post-compose-anon",
        user_id: str = "post-compose-anon",
        **kwargs: Any,
    ) -> dict[str, Any]:
        voice = brand_voice or {}
        out: dict[str, Any] = {"schema_version": SCHEMA_VERSION, "drafts": {}, "errors": {}}
        for p in platforms:
            if p not in PLATFORM_CAPS:
                out["errors"][p] = f"unsupported platform: {p}"
                continue
            try:
                content = await llm_chat(
                    run_id=run_id,
                    user_id=user_id,
                    role="rova-exec",
                    messages=[
                        {"role": "system", "content": _system_prompt(p, voice)},
                        {
                            "role": "user",
                            "content": (
                                f"TOPIC: {topic}\n"
                                + (f"CTA: {cta}\n" if cta else "")
                                + "Draft now."
                            ),
                        },
                    ],
                    max_tokens=900,
                    temperature=0.7,
                )
            except Exception as exc:
                logger.warning("post_compose.llm_failed", platform=p, error=str(exc))
                out["errors"][p] = f"llm call failed: {exc}"
                continue
            try:
                parsed = _extract_json(content)
            except Exception as exc:
                logger.warning("post_compose.malformed_json", platform=p, error=str(exc))
                out["errors"][p] = f"malformed llm json: {exc}"
                continue
            out["drafts"][p] = _enforce_caps(parsed, p)
        out["ok"] = bool(out["drafts"])
        return out


__all__ = ["Tool", "PostComposeArgs", "PLATFORM_CAPS"]
