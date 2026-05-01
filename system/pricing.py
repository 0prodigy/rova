"""
system/pricing.py — PricingMode for products.

Phase 1 Slice 1c: products declare a pricing_mode that the engine uses to
route LLM calls correctly without each skill knowing the policy:

    HOSTED_PAID   — Rova-hosted, Rova pays the LLM bill. Use the LiteLLM
                    proxy with Rova's master key. Cost cap is per-user
                    (Rova's choice). This is the default for Phase-0/1 PoCs.

    HOSTED_BYOK   — Rova-hosted, user supplies their own LLM key. Engine
                    looks up `user_llm_keys`, decrypts, calls the provider
                    directly. Daily USD cap is the user's setting. Already
                    implemented inside `rova_agent.llm.llm_chat` as the BYOK
                    fall-through; pricing_mode just makes the choice explicit.

    SELF_HOSTED   — User runs the OSS stack themselves. Use the LiteLLM
                    proxy at $LITELLM_BASE_URL with whatever they configured
                    (master key, fallback chain). No cost cap.

The active behavioral split today is between BYOK and the LiteLLM proxy —
that's what `rova_agent.llm.llm_chat` already handles. PricingMode is the
explicit knob future skills need to pick a policy without each skill
re-implementing the BYOK probe.

For Slice 1c we plumb the field through Product → system.llm.llm_chat;
the routing keeps the existing BYOK fall-through for HOSTED_BYOK, and uses
the LiteLLM proxy directly for HOSTED_PAID + SELF_HOSTED.
"""

from __future__ import annotations

from enum import Enum

__all__ = ["PricingMode"]


class PricingMode(str, Enum):
    HOSTED_PAID = "hosted_paid"
    HOSTED_BYOK = "hosted_byok"
    SELF_HOSTED = "self_hosted"
