"""
LLM client — sole outbound LLM egress via LiteLLM proxy (ADR-024).

All LLM calls go through the LiteLLM proxy at LITELLM_BASE_URL.
No direct anthropic/openai/google-genai imports anywhere in app code.

Required headers on every call:
  x-rova-run-id    — UUID of the agent run (for tracing + metering)
  x-rova-user-id   — UUID of the user (for per-user metering + cost cap)
  x-rova-role      — one of: rova-plan | rova-exec | rova-classify

The model name maps to a LiteLLM role group. Fallback chain (Wave A1, ADR-024):
  rova-plan:     Gemini 2.5 Flash → GPT-4o        → Claude Sonnet 4.6
  rova-exec:     Gemini 2.5 Flash → GPT-4o-mini   → Claude Sonnet 4.6
  rova-classify: Gemini 2.5 Flash → GPT-4o-mini   → Claude Haiku 4.5

Fallback is handled entirely by the LiteLLM proxy (litellm_settings.fallbacks in
config.yaml). The client sends model=<role> and LiteLLM routes + falls back
transparently. The response.model field reflects which actual model served the call.
"""

from __future__ import annotations

import structlog
from openai import AsyncOpenAI, DefaultAsyncHttpxClient

from rova_agent.byok import (
    LLMCapExceededError,
    call_provider_direct,
    fetch_user_key,
    spent_today_usd,
    touch_user_key_used,
)

logger = structlog.get_logger(__name__)

# Re-export so callers can `except llm.LLMCapExceededError`.
__all__ = ["llm_chat", "get_llm_client", "LLMCapExceededError"]

_client: AsyncOpenAI | None = None


def get_llm_client() -> AsyncOpenAI:
    """Return the singleton LiteLLM-backed OpenAI-compatible async client."""
    global _client
    if _client is not None:
        return _client

    from rova_agent.settings import get_settings
    settings = get_settings()

    _client = AsyncOpenAI(
        base_url=settings.LITELLM_BASE_URL + "/v1",
        api_key=settings.LITELLM_MASTER_KEY,
        http_client=DefaultAsyncHttpxClient(
            # 120s timeout matches LiteLLM proxy config
            timeout=120.0,
        ),
    )
    logger.info("llm.client.created", base_url=settings.LITELLM_BASE_URL)
    return _client


async def llm_chat(
    *,
    run_id: str,
    user_id: str,
    role: str = "rova-exec",
    messages: list[dict],
    max_tokens: int = 1024,
    temperature: float = 0.3,
    **kwargs,
) -> str:
    """
    Call LiteLLM proxy with required Rova headers.

    Args:
        run_id: Agent run UUID — traced by Langfuse + metered by gateway.
        user_id: User UUID — for per-user cost cap enforcement.
        role: LiteLLM model group ("rova-plan", "rova-exec", "rova-classify").
        messages: OpenAI-format message list.
        max_tokens: Max completion tokens.
        temperature: Sampling temperature.

    Returns:
        The assistant message content as a string.

    Raises:
        openai.APIError: On LiteLLM proxy errors (propagated to caller for retry budget).
    """
    if role not in ("rova-plan", "rova-exec", "rova-classify"):
        raise ValueError(f"Unknown LiteLLM role: {role!r}. Must be rova-plan | rova-exec | rova-classify")

    # ── BYOK path (Wave-2 T-W2-T1) ─────────────────────────────────────────
    # If the caller has a stored personal LLM key in user_llm_keys, bypass
    # the LiteLLM proxy and call the provider directly. Enforce the user's
    # daily USD cap before the call.
    from rova_agent.settings import get_settings as _get_settings
    _settings = _get_settings()
    if _settings.PG_CRYPT_KEY:
        try:
            user_key = await fetch_user_key(user_id, _settings.PG_CRYPT_KEY)
        except Exception as exc:
            logger.warning("byok.fetch.failed", user_id=user_id, err=str(exc))
            user_key = None
        if user_key is not None:
            spent = await spent_today_usd(user_id)
            if spent >= user_key.daily_usd_cap:
                raise LLMCapExceededError(spent, user_key.daily_usd_cap)
            content = await call_provider_direct(
                user_key=user_key,
                role=role,
                messages=messages,
                max_tokens=max_tokens,
                temperature=temperature,
            )
            await touch_user_key_used(user_id)
            logger.info(
                "llm.chat.byok",
                role=role,
                provider=user_key.provider,
                run_id=run_id,
                user_id=user_id,
            )
            return content

    client = get_llm_client()

    response = await client.chat.completions.create(
        model=role,
        messages=messages,
        max_tokens=max_tokens,
        temperature=temperature,
        extra_headers={
            "x-rova-run-id": run_id,
            "x-rova-user-id": user_id,
            "x-rova-role": role,
        },
        **kwargs,
    )

    content = response.choices[0].message.content or ""
    # response.model reflects the actual underlying model used by LiteLLM —
    # this will differ from `role` when the proxy fell back to a secondary provider.
    actual_model = response.model or role
    logger.info(
        "llm.chat.completed",
        role=role,
        actual_model=actual_model,
        fell_back=(actual_model != role),
        run_id=run_id,
        prompt_tokens=response.usage.prompt_tokens if response.usage else None,
        completion_tokens=response.usage.completion_tokens if response.usage else None,
    )
    return content
