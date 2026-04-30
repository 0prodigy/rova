"""
BYOK helpers (Wave-2 T-W2-T1) — fetch a user's encrypted LLM key from
Postgres, decrypt via the SECURITY DEFINER `get_user_llm_key` RPC, and
enforce a daily USD cap from `usage_events`.

When a user has a key, we BYPASS the LiteLLM proxy and call the provider
directly (matching app/src/lib/litellm.ts). Reconfiguring the LiteLLM proxy
to inject per-user upstream credentials per call is too invasive for a
single ticket; direct routing is the simpler ship.
"""
from __future__ import annotations

import datetime as _dt
from dataclasses import dataclass
from typing import Optional

import httpx
import structlog

from rova_agent.db import get_pool

logger = structlog.get_logger(__name__)


class LLMCapExceededError(RuntimeError):
    """Raised when a user's daily USD cap has been hit."""

    def __init__(self, spent_usd: float, cap_usd: float) -> None:
        self.spent_usd = spent_usd
        self.cap_usd = cap_usd
        super().__init__(
            f"Daily LLM cap exceeded: ${spent_usd:.2f} of ${cap_usd:.2f} used. "
            "Raise the cap on /jobright/settings or wait until tomorrow."
        )


@dataclass(frozen=True)
class UserKey:
    provider: str  # 'anthropic' | 'openai' | 'gemini'
    key: str
    daily_usd_cap: float


async def fetch_user_key(user_id: str, crypt_key: str) -> Optional[UserKey]:
    """Return the decrypted user key (or None if none stored)."""
    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT provider, key, daily_usd_cap FROM public.get_user_llm_key($1::uuid, $2)",
            user_id,
            crypt_key,
        )
    if row is None:
        return None
    return UserKey(
        provider=row["provider"],
        key=row["key"],
        daily_usd_cap=float(row["daily_usd_cap"]),
    )


async def spent_today_usd(user_id: str) -> float:
    """Sum today's (UTC) usage_events.cost_usd for the user."""
    start = _dt.datetime.now(_dt.timezone.utc).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    pool = await get_pool()
    async with pool.acquire() as conn:
        total = await conn.fetchval(
            "SELECT COALESCE(SUM(cost_usd), 0) FROM public.usage_events "
            "WHERE user_id = $1::uuid AND occurred_at >= $2",
            user_id,
            start,
        )
    return float(total or 0.0)


async def touch_user_key_used(user_id: str) -> None:
    """Best-effort last_used_at marker."""
    try:
        pool = await get_pool()
        async with pool.acquire() as conn:
            await conn.execute(
                "SELECT public.touch_user_llm_key_used($1::uuid)",
                user_id,
            )
    except Exception as exc:  # pragma: no cover — non-fatal
        logger.debug("byok.touch.failed", err=str(exc))


def _model_for(provider: str, role: str) -> str:
    if provider == "anthropic":
        return (
            "claude-sonnet-4-5-20250929"
            if role == "rova-plan"
            else "claude-haiku-4-5-20251001"
        )
    if provider == "openai":
        return "gpt-4o" if role == "rova-plan" else "gpt-4o-mini"
    return "gemini-2.5-flash"


async def call_provider_direct(
    *,
    user_key: UserKey,
    role: str,
    messages: list[dict],
    max_tokens: int,
    temperature: float,
) -> str:
    """Call the provider's API directly, return the assistant content."""
    model = _model_for(user_key.provider, role)
    timeout = httpx.Timeout(120.0)

    if user_key.provider == "anthropic":
        system = next((m["content"] for m in messages if m.get("role") == "system"), None)
        conv = [m for m in messages if m.get("role") != "system"]
        body: dict = {
            "model": model,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "messages": conv,
        }
        if system:
            body["system"] = system
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(
                "https://api.anthropic.com/v1/messages",
                json=body,
                headers={
                    "x-api-key": user_key.key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
            )
        if resp.status_code >= 300:
            raise RuntimeError(f"Anthropic {resp.status_code}: {resp.text[:400]}")
        data = resp.json()
        for part in data.get("content", []):
            if part.get("type") == "text":
                return part.get("text") or ""
        return ""

    if user_key.provider == "openai":
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                json={
                    "model": model,
                    "messages": messages,
                    "max_tokens": max_tokens,
                    "temperature": temperature,
                },
                headers={
                    "authorization": f"Bearer {user_key.key}",
                    "content-type": "application/json",
                },
            )
        if resp.status_code >= 300:
            raise RuntimeError(f"OpenAI {resp.status_code}: {resp.text[:400]}")
        data = resp.json()
        return data["choices"][0]["message"]["content"] or ""

    # gemini
    sys_parts = [{"text": m["content"]} for m in messages if m.get("role") == "system"]
    contents = [
        {
            "role": "model" if m.get("role") == "assistant" else "user",
            "parts": [{"text": m.get("content", "")}],
        }
        for m in messages
        if m.get("role") != "system"
    ]
    body = {
        "contents": contents,
        "generationConfig": {"temperature": temperature, "maxOutputTokens": max_tokens},
    }
    if sys_parts:
        body["systemInstruction"] = {"parts": sys_parts}
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        f"?key={user_key.key}"
    )
    async with httpx.AsyncClient(timeout=timeout) as client:
        resp = await client.post(
            url, json=body, headers={"content-type": "application/json"}
        )
    if resp.status_code >= 300:
        raise RuntimeError(f"Gemini {resp.status_code}: {resp.text[:400]}")
    data = resp.json()
    candidates = data.get("candidates") or []
    if not candidates:
        return ""
    parts = (candidates[0].get("content") or {}).get("parts") or []
    return parts[0].get("text") if parts else ""
