"""
rova_agent.tools.registry.swipe_match — semantic search over user swipe-file.

pgvector cosine similarity over `pattern_bank` (migration 035) for rows where
`pattern_type='swipe_post' AND product='creator'`. Returns the top-K matches
the agent should reference when adapting a draft to the user's voice.

Embedding egress goes through the LiteLLM proxy at LITELLM_BASE_URL/v1/embeddings
(no direct OpenAI/Gemini SDK — ADR-024).

Returns (always a dict, never raises on user-input or DB errors):
  {schema_version, ok, matches:[{id,title,body,tags,similarity}], reason?}
"""

from __future__ import annotations

from typing import Any, Type

import httpx
import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

from rova_agent.db import get_pool
from rova_agent.settings import get_settings

logger = structlog.get_logger(__name__)

SCHEMA_VERSION = "v1"
EMBEDDING_MODEL = "text-embedding-3-small"
EMBEDDING_DIM = 1536


class SwipeMatchArgs(BaseModel):
    user_id: str = Field(..., description="Owner user_id (RLS scope).")
    query: str = Field(..., description="Free-text query — topic, hook, theme.")
    k: int = Field(default=5, ge=1, le=25)


async def _embed(text: str, *, run_id: str, user_id: str) -> list[float]:
    settings = get_settings()
    base = settings.LITELLM_BASE_URL.rstrip("/")
    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.post(
            f"{base}/v1/embeddings",
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {settings.LITELLM_MASTER_KEY}",
                "x-rova-run-id": run_id,
                "x-rova-user-id": user_id,
                "x-rova-role": "rova-classify",
            },
            json={"model": EMBEDDING_MODEL, "input": text},
        )
    resp.raise_for_status()
    body = resp.json()
    vec = body.get("data", [{}])[0].get("embedding")
    if not isinstance(vec, list) or len(vec) != EMBEDDING_DIM:
        raise ValueError(f"unexpected embedding length: {len(vec) if isinstance(vec, list) else 'none'}")
    return vec


def _vec_lit(v: list[float]) -> str:
    # pgvector text wire format
    return "[" + ",".join(str(x) for x in v) + "]"


class Tool(BaseTool):
    """Top-K swipe-file recall (pattern_bank pgvector) for the current user."""

    name: str = "swipe_match"
    description: str = (
        "Cosine-similarity recall over the user's creator swipe-file in pattern_bank."
    )
    args_schema: Type[BaseModel] = SwipeMatchArgs
    category: str = "registry"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> Any:  # type: ignore[override]
        raise NotImplementedError("async-only")

    async def _arun(  # type: ignore[override]
        self,
        user_id: str,
        query: str,
        k: int = 5,
        *,
        run_id: str = "swipe-match-anon",
        **kwargs: Any,
    ) -> dict[str, Any]:
        try:
            vec = await _embed(query, run_id=run_id, user_id=user_id)
        except Exception as exc:
            logger.warning("swipe_match.embed_failed", error=str(exc))
            return {"schema_version": SCHEMA_VERSION, "ok": False, "matches": [], "reason": f"embed: {exc}"}

        try:
            pool = await get_pool()
            async with pool.acquire() as conn:
                rows = await conn.fetch(
                    """
                    SELECT id, title, body, tags, use_count,
                           1 - (embedding <=> $1::vector) AS similarity
                      FROM public.pattern_bank
                     WHERE user_id = $2::uuid
                       AND product = 'creator'
                       AND pattern_type = 'swipe_post'
                       AND embedding IS NOT NULL
                  ORDER BY embedding <=> $1::vector
                     LIMIT $3
                    """,
                    _vec_lit(vec),
                    user_id,
                    k,
                )
        except Exception as exc:
            logger.warning("swipe_match.db_failed", error=str(exc))
            return {"schema_version": SCHEMA_VERSION, "ok": False, "matches": [], "reason": f"db: {exc}"}

        matches = [
            {
                "id": str(r["id"]),
                "title": r["title"],
                "body": r["body"],
                "tags": list(r["tags"] or []),
                "use_count": int(r["use_count"] or 0),
                "similarity": float(r["similarity"]) if r["similarity"] is not None else 0.0,
            }
            for r in rows
        ]
        return {"schema_version": SCHEMA_VERSION, "ok": True, "matches": matches}


__all__ = ["Tool", "SwipeMatchArgs"]
