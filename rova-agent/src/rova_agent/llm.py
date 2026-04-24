"""
LLM client — sole outbound LLM egress via LiteLLM proxy (ADR-024).

All LLM calls go through the LiteLLM proxy at LITELLM_BASE_URL.
No direct anthropic/openai/google-genai imports anywhere in app code.

Required headers on every call:
  x-rova-run-id    — UUID of the agent run (for tracing + metering)
  x-rova-user-id   — UUID of the user (for per-user metering + cost cap)
  x-rova-role      — one of: rova-plan | rova-exec | rova-classify

The model name maps to a LiteLLM role group, e.g.:
  model="rova-exec" → LiteLLM routes to Sonnet → GPT-4.1-mini → Gemini Flash
"""

from __future__ import annotations

import structlog
from openai import AsyncOpenAI, DefaultAsyncHttpxClient

logger = structlog.get_logger(__name__)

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
    logger.info(
        "llm.chat.completed",
        role=role,
        run_id=run_id,
        prompt_tokens=response.usage.prompt_tokens if response.usage else None,
        completion_tokens=response.usage.completion_tokens if response.usage else None,
    )
    return content
