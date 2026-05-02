"""
Embedding via the LiteLLM proxy (ADR-024 — sole LLM egress).

Per ADR-005 the existing `agent_memory_long.embedding` column is vector(768);
we use Gemini `gemini-embedding-001` with `outputDimensionality=768` (sent as
the OpenAI-spec `dimensions` field in the `/v1/embeddings` payload, which
LiteLLM forwards) so existing rows stay queryable. The model string is routed
through LiteLLM `/v1/embeddings` rather than calling Gemini directly — the
proxy handles provider auth and Langfuse tracing.

Slice 1d follow-up (2026-05-02): Google retired `text-embedding-004` from
v1beta; `gemini-embedding-001` is the successor and is the only Gemini
embedding model accepting fresh API keys. The 768-dim choice keeps the
`agent_memory_long.embedding vector(768)` column unchanged.

LRU cache (1000 entries) keyed on SHA256 of content string.
Redis cache is not used (PRINCIPLES.md: no new vendor without ADR).

Usage cost is written to `usage_events` (category=embedding) when a pool
is supplied. Cached hits produce zero usage events.
"""

from __future__ import annotations

import hashlib
import json
from functools import lru_cache
from typing import Any

import httpx
import structlog

logger = structlog.get_logger(__name__)

# ── Embedding model config ────────────────────────────────────────────────
# Model string is sent to LiteLLM as-is. The proxy maps it to the underlying
# provider (Gemini → gemini-embedding-001) per infra/litellm/config.yaml.
EMBEDDING_MODEL = "gemini-embedding-001"
EMBEDDING_DIM = 768

# ── In-process LRU cache (1000 entries, keyed on SHA256(content)) ─────────
_cache: dict[str, list[float]] = {}
_CACHE_MAX = 1000


def _content_hash(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def _cache_get(text: str) -> list[float] | None:
    return _cache.get(_content_hash(text))


def _cache_put(text: str, embedding: list[float]) -> None:
    if len(_cache) >= _CACHE_MAX:
        # Evict the oldest 10% (dict preserves insertion order in Py 3.7+)
        keys_to_evict = list(_cache.keys())[: _CACHE_MAX // 10]
        for k in keys_to_evict:
            del _cache[k]
    _cache[_content_hash(text)] = embedding


# ── Main embed function ───────────────────────────────────────────────────

async def embed(
    text: str,
    *,
    pool: Any = None,
    user_id: str | None = None,
    run_id: str | None = None,
) -> list[float]:
    """
    Embed a single text string using Gemini gemini-embedding-001 at 768 dim.

    Returns a 768-dim float list. Cache hit → no API call, no usage event.
    Cache miss → API call + optional usage_events write when pool is provided.

    Args:
        text:    Content to embed.
        pool:    asyncpg Pool for usage_events write (optional).
        user_id: For usage tracking (optional).
        run_id:  For usage tracking (optional).
    """
    # Cache hit: no API call, no cost
    cached = _cache_get(text)
    if cached is not None:
        logger.debug("embed.cache_hit", length=len(text))
        return cached

    from rova_agent.settings import get_settings
    settings = get_settings()

    url = f"{settings.LITELLM_BASE_URL}/v1/embeddings"
    headers = {
        "Authorization": f"Bearer {settings.LITELLM_MASTER_KEY}",
        "Content-Type": "application/json",
        # LiteLLM enforces these headers (ADR-024). Use placeholders when
        # caller doesn't supply ids so the proxy header check passes.
        "x-rova-run-id": run_id or "memory-embed",
        "x-rova-user-id": user_id or "00000000-0000-0000-0000-000000000000",
        "x-rova-role": "rova-classify",
    }
    payload = {
        "model": EMBEDDING_MODEL,
        "input": text,
        # Gemini gemini-embedding-001 native dim is 3072; LiteLLM forwards
        # OpenAI-spec `dimensions` to Gemini's `outputDimensionality`. Belt
        # to the config-side default in infra/litellm/config.yaml — keeps
        # the 768 contract local to the caller, won't drift if config edits.
        "dimensions": EMBEDDING_DIM,
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.post(url, json=payload, headers=headers)
        response.raise_for_status()

    data = response.json()
    # OpenAI-compatible embeddings response (LiteLLM normalises Gemini → this).
    embedding: list[float] = data["data"][0]["embedding"]

    if len(embedding) != EMBEDDING_DIM:
        raise ValueError(
            f"Expected {EMBEDDING_DIM}-dim embedding from {EMBEDDING_MODEL}, "
            f"got {len(embedding)}"
        )

    _cache_put(text, embedding)

    # Track embedding cost (1 input token ≈ per-char estimate; Gemini embedding is flat per call)
    if pool and user_id:
        try:
            from rova_agent.observability.cost import record_usage
            await record_usage(
                user_id=user_id,
                model=EMBEDDING_MODEL,
                provider="litellm",
                # Gemini embedding pricing: flat per 1k chars; approximate as tokens
                prompt_tokens=max(1, len(text) // 4),
                completion_tokens=0,
                category="embedding",
                run_id=run_id,
                pool=pool,
            )
        except Exception as exc:
            logger.warning("embed.cost_record_failed", error=str(exc))

    logger.debug("embed.computed", model=EMBEDDING_MODEL, dim=EMBEDDING_DIM, length=len(text))
    return embedding


async def embed_batch(
    texts: list[str],
    *,
    pool: Any = None,
    user_id: str | None = None,
    run_id: str | None = None,
) -> list[list[float]]:
    """
    Embed a list of texts. Returns embeddings in the same order.

    Cache hits are resolved without API calls. Remaining texts are fetched
    individually (Gemini batch embedding endpoint is not available in v1beta).
    """
    results: list[list[float] | None] = [None] * len(texts)
    uncached_indices: list[int] = []

    for i, text in enumerate(texts):
        cached = _cache_get(text)
        if cached is not None:
            results[i] = cached
        else:
            uncached_indices.append(i)

    for i in uncached_indices:
        results[i] = await embed(
            texts[i],
            pool=pool,
            user_id=user_id,
            run_id=run_id,
        )

    return results  # type: ignore[return-value]


def cache_size() -> int:
    """Return the current embedding cache size (for metrics/debugging)."""
    return len(_cache)
