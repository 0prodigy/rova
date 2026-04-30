"""
rova_agent.tools.registry.collab_pitch — generate brand-collab outreach.

Inputs the brand profile + creator's voice + a (optional) template hint and
emits a single email/DM-shaped pitch string + structured terms. Templates
come from the user's `pattern_bank` rows where `pattern_type='collab_pitch'`
when `template_pattern_id` is supplied; otherwise a sane built-in template
is used.

LLM egress: `rova_agent.llm.llm_chat` only (ADR-024).
"""

from __future__ import annotations

import json
import re
from typing import Any, Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

from rova_agent.db import get_pool
from rova_agent.llm import llm_chat  # patched in tests

logger = structlog.get_logger(__name__)

SCHEMA_VERSION = "v1"

_DEFAULT_TEMPLATE = (
    "Hi {contact_name},\n\n"
    "I'm {creator_handle} — I {creator_one_liner}. "
    "I've been following {brand_name} for a while; "
    "{brand_relevance_specific}.\n\n"
    "Concrete proposal: {deliverables}. Suggested fee {fee_usd_band}, "
    "{exclusivity}.\n\n"
    "Happy to send a one-pager with reach data and case studies if useful.\n\n"
    "— {creator_handle}"
)


class CollabPitchArgs(BaseModel):
    user_id: str = Field(..., description="Creator user_id (RLS scope for template lookup).")
    brand_name: str = Field(...)
    brand_url: str | None = None
    contact_name: str | None = None
    creator_handle: str = Field(..., description="The creator's public handle / display name.")
    creator_voice: dict[str, Any] = Field(default_factory=dict)
    proposed_terms: dict[str, Any] = Field(
        default_factory=dict,
        description="{scope, deliverables, fee_usd, exclusivity} — any subset.",
    )
    template_pattern_id: str | None = Field(
        default=None, description="Optional pattern_bank.id of a saved pitch template."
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


async def _load_template(user_id: str, pattern_id: str) -> str | None:
    try:
        pool = await get_pool()
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT body FROM public.pattern_bank
                 WHERE id = $1::uuid
                   AND user_id = $2::uuid
                   AND product = 'creator'
                   AND pattern_type = 'collab_pitch'
                """,
                pattern_id,
                user_id,
            )
    except Exception as exc:
        logger.warning("collab_pitch.template_load_failed", error=str(exc))
        return None
    if not row:
        return None
    body = row["body"]
    # body is jsonb — accept {"template": "..."} or a raw string-shaped jsonb.
    if isinstance(body, dict) and isinstance(body.get("template"), str):
        return body["template"]
    if isinstance(body, str):
        return body
    return None


class Tool(BaseTool):
    """Draft a brand-collab outreach (email/DM) using LiteLLM + saved templates."""

    name: str = "collab_pitch"
    description: str = "Generate a brand-collab pitch from voice + optional saved template."
    args_schema: Type[BaseModel] = CollabPitchArgs
    category: str = "registry"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> Any:  # type: ignore[override]
        raise NotImplementedError("async-only")

    async def _arun(  # type: ignore[override]
        self,
        user_id: str,
        brand_name: str,
        creator_handle: str,
        brand_url: str | None = None,
        contact_name: str | None = None,
        creator_voice: dict[str, Any] | None = None,
        proposed_terms: dict[str, Any] | None = None,
        template_pattern_id: str | None = None,
        *,
        run_id: str = "collab-pitch-anon",
        **kwargs: Any,
    ) -> dict[str, Any]:
        voice = creator_voice or {}
        terms = proposed_terms or {}

        template = _DEFAULT_TEMPLATE
        if template_pattern_id:
            loaded = await _load_template(user_id, template_pattern_id)
            if loaded:
                template = loaded

        sys_prompt = (
            "You write concise brand-collab outreach for a creator. "
            "Output ONLY a single JSON object with keys: "
            '{"subject": str, "body": str, "proposed_terms": {"scope": str, '
            '"deliverables": str, "fee_usd": int|null, "exclusivity": str}}. '
            "Body must follow the TEMPLATE shape but personalised. "
            "Subject ≤80 chars. Body ≤1200 chars. No markdown. No emoji."
        )
        user_prompt = (
            f"BRAND: {brand_name}{' (' + brand_url + ')' if brand_url else ''}\n"
            f"CONTACT: {contact_name or 'team'}\n"
            f"CREATOR HANDLE: {creator_handle}\n"
            f"VOICE TONE: {voice.get('tone', 'concise, specific, low-fluff')}\n"
            f"PROPOSED TERMS: {json.dumps(terms)}\n"
            f"TEMPLATE:\n{template}\n"
            "Draft now."
        )

        try:
            content = await llm_chat(
                run_id=run_id,
                user_id=user_id,
                role="rova-exec",
                messages=[
                    {"role": "system", "content": sys_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                max_tokens=900,
                temperature=0.5,
            )
        except Exception as exc:
            logger.error("collab_pitch.llm_failed", error=str(exc))
            return {
                "schema_version": SCHEMA_VERSION,
                "ok": False,
                "reason": f"llm: {exc}",
            }

        try:
            parsed = _extract_json(content)
        except Exception as exc:
            return {
                "schema_version": SCHEMA_VERSION,
                "ok": False,
                "reason": f"malformed: {exc}",
                "raw": content[:500] if isinstance(content, str) else "",
            }

        subject = (parsed.get("subject") or "").strip()[:200]
        body = (parsed.get("body") or "").strip()
        out_terms = parsed.get("proposed_terms") or terms
        return {
            "schema_version": SCHEMA_VERSION,
            "ok": bool(subject and body),
            "subject": subject,
            "body": body,
            "proposed_terms": out_terms,
        }


__all__ = ["Tool", "CollabPitchArgs"]
