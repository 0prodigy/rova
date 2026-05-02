"""
rova_agent.embeddings — Single source of truth for 1536-dim embeddings.

Uses LangChain OpenAIEmbeddings (text-embedding-3-small, 1536-dim).
Routes through LiteLLM proxy at OPENAI_BASE_URL when set (ADR-024).

Used by:
  - tools.memory.search  (agent_memory_long — widened to 1536-dim in migration 027)
  - tools.memory.write   (agent_memory_long — widened to 1536-dim in migration 027)
  - tools.memory.skill_recall   (skill_library + cross_user_skills — 1536-dim per migration 026)
  - tools.memory.skill_promote  (cross_user_skills — 1536-dim per migration 026)

Why not the existing rova_agent/memory/embed.py?
  That helper uses Gemini gemini-embedding-001 (768-dim) for agent_memory_long.
  Migration 026 notes that skill tables require a 1536-dim model. This helper
  consolidates to a single embedding model (OpenAI text-embedding-3-small) and
  migration 027 widens agent_memory_long to 1536-dim to match.

If OPENAI_API_KEY is missing, embed() raises ValueError — callers catch and return
BaseTool error strings (no crash, no stacktrace to user).
"""

from __future__ import annotations

import os

import structlog
from langchain_openai import OpenAIEmbeddings

logger = structlog.get_logger(__name__)

# ── Single dimension constant — all callers must use this ─────────────────────
EMBEDDING_DIM = 1536

# ── Singleton embeddings client ───────────────────────────────────────────────
# Routed through LiteLLM proxy at OPENAI_BASE_URL/v1 when set (ADR-024).
# Falls back to direct OpenAI when OPENAI_BASE_URL is not set.
#
# For routing through LiteLLM, set in environment:
#   OPENAI_BASE_URL=http://litellm:4000/v1
#   OPENAI_API_KEY=<LITELLM_MASTER_KEY>
_embeddings: OpenAIEmbeddings | None = None


def _get_embeddings() -> OpenAIEmbeddings:
    """Return singleton OpenAIEmbeddings, lazily constructed."""
    global _embeddings
    if _embeddings is not None:
        return _embeddings

    api_key = os.getenv("OPENAI_API_KEY")
    base_url = os.getenv("OPENAI_BASE_URL")

    if not api_key:
        raise ValueError(
            "OPENAI_API_KEY is not set. "
            "Set OPENAI_API_KEY (and optionally OPENAI_BASE_URL for LiteLLM routing) "
            "to enable memory and skill embedding tools."
        )

    kwargs: dict = {
        "model": "text-embedding-3-small",
        "api_key": api_key,
    }
    if base_url:
        kwargs["base_url"] = base_url
        logger.info("embeddings.litellm_routing", base_url=base_url)
    else:
        logger.info("embeddings.direct_openai")

    _embeddings = OpenAIEmbeddings(**kwargs)
    return _embeddings


async def embed(text: str) -> list[float]:
    """
    Embed a single text string using text-embedding-3-small (1536-dim).

    Raises ValueError if OPENAI_API_KEY is not configured.
    """
    client = _get_embeddings()
    vector = await client.aembed_query(text)
    if len(vector) != EMBEDDING_DIM:
        raise ValueError(
            f"Expected {EMBEDDING_DIM}-dim embedding, got {len(vector)}. "
            f"Check model configuration."
        )
    logger.debug("embeddings.embed", dim=len(vector), text_length=len(text))
    return vector


async def embed_batch(texts: list[str]) -> list[list[float]]:
    """
    Embed a list of texts (1536-dim each).

    Raises ValueError if OPENAI_API_KEY is not configured.
    """
    client = _get_embeddings()
    vectors = await client.aembed_documents(texts)
    logger.debug("embeddings.embed_batch", count=len(texts))
    return vectors
