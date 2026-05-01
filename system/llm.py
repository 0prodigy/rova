"""
system/llm.py — engine façade for the LiteLLM gateway.

Phase 1 Slice 1b: products/<slug>/skills/* used to import
`rova_agent.llm.llm_chat` directly. This module re-exports it (plus the
BYOK cap exception) so the engine boundary lives in `system/`, not in
rova_agent. No behavior change yet — the underlying client is still
rova_agent.llm.

Future Phase 1 work (Content Creator) may surface gaps; we'll widen this
surface only when a second product forces the call.
"""

from __future__ import annotations

from rova_agent.llm import LLMCapExceededError, get_llm_client, llm_chat

__all__ = ["llm_chat", "get_llm_client", "LLMCapExceededError"]
