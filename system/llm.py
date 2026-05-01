"""
system/llm.py — engine façade for the LiteLLM gateway.

Phase 1 Slice 1c: products declare a `pricing_mode` on their Product
singleton. The `llm_chat(product, ...)` wrapper uses it to pick:

    HOSTED_PAID  → bypass BYOK probe, go straight to the LiteLLM proxy
                   with Rova's master key. This is the default.
    HOSTED_BYOK  → use the existing BYOK path in `rova_agent.llm.llm_chat`
                   (looks up user_llm_keys, decrypts, calls provider direct).
    SELF_HOSTED  → same as HOSTED_PAID (LiteLLM proxy at $LITELLM_BASE_URL,
                   user-configured fallback chain). No cost cap.

The `_llm_chat_proxy_only` codepath replicates the proxy half of
`rova_agent.llm.llm_chat` minus the BYOK probe. We don't fork the existing
function — we wrap it: HOSTED_BYOK calls the original (which still tries
BYOK first, falls through to proxy if no key); HOSTED_PAID and SELF_HOSTED
hit the proxy directly so a stale BYOK row can never accidentally bill the
user on a hosted-paid product.

For backward compat we also expose the old positional `llm_chat(...)` that
takes no product (assumes HOSTED_PAID). Existing callers in
`rova_agent/...` are not engaged on the Product context model and continue
working unchanged via the re-export of `rova_agent.llm.llm_chat` under the
name `legacy_llm_chat`.
"""

from __future__ import annotations

import structlog

from rova_agent.llm import LLMCapExceededError, get_llm_client
from rova_agent.llm import llm_chat as legacy_llm_chat
from system.pricing import PricingMode
from system.product import Product

__all__ = [
    "llm_chat",
    "legacy_llm_chat",
    "get_llm_client",
    "LLMCapExceededError",
]

logger = structlog.get_logger(__name__)


async def _llm_chat_proxy_only(
    *,
    run_id: str,
    user_id: str,
    role: str,
    messages: list[dict],
    max_tokens: int,
    temperature: float,
    **kwargs,
) -> str:
    """
    LiteLLM-proxy-only call. No BYOK probe. Used by HOSTED_PAID and
    SELF_HOSTED so a stale `user_llm_keys` row can never accidentally bill
    the user on a hosted-paid product.
    """
    if role not in ("rova-plan", "rova-exec", "rova-classify"):
        raise ValueError(
            f"Unknown LiteLLM role: {role!r}. "
            "Must be rova-plan | rova-exec | rova-classify"
        )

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
    actual_model = response.model or role
    logger.info(
        "system.llm.chat.completed",
        role=role,
        actual_model=actual_model,
        fell_back=(actual_model != role),
        run_id=run_id,
        prompt_tokens=response.usage.prompt_tokens if response.usage else None,
        completion_tokens=response.usage.completion_tokens if response.usage else None,
    )
    return content


async def llm_chat(
    product: Product,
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
    Product-aware LLM call. Routes per `product.pricing_mode`:

      HOSTED_PAID  → LiteLLM proxy only (no BYOK probe).
      HOSTED_BYOK  → BYOK first, fall through to proxy.
      SELF_HOSTED  → LiteLLM proxy only.

    Returns the assistant message content.

    Raises:
      LLMCapExceededError: HOSTED_BYOK only, when the user's daily cap is hit.
      openai.APIError:     proxy errors propagate to the caller's retry budget.
    """
    if product.pricing_mode is PricingMode.HOSTED_BYOK:
        return await legacy_llm_chat(
            run_id=run_id,
            user_id=user_id,
            role=role,
            messages=messages,
            max_tokens=max_tokens,
            temperature=temperature,
            **kwargs,
        )
    # HOSTED_PAID or SELF_HOSTED — proxy directly.
    return await _llm_chat_proxy_only(
        run_id=run_id,
        user_id=user_id,
        role=role,
        messages=messages,
        max_tokens=max_tokens,
        temperature=temperature,
        **kwargs,
    )
