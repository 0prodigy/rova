"""
Light LLM summarisation helper for compact_short().

Routes through the LiteLLM proxy (ADR-024) via rova_agent.llm.llm_chat.
Separated from store.py to avoid circular imports between store.py and settings.py.
"""

from __future__ import annotations

import structlog

from rova_agent.llm import llm_chat

logger = structlog.get_logger(__name__)


async def compact_text(raw: str) -> str:
    """
    Use the rova-classify LiteLLM role to summarise short-term memory items.

    Returns the summary string. If the LLM call fails, the caller falls back
    to truncation — no exception should propagate from here on a sane path.
    """
    messages = [
        {
            "role": "user",
            "content": (
                "Summarise the following agent working memory items into a "
                "concise paragraph (≤200 words). Keep facts, discard duplication.\n\n"
                + raw
            ),
        }
    ]

    try:
        return (
            await llm_chat(
                run_id="memory-compact",
                user_id="00000000-0000-0000-0000-000000000000",
                role="rova-classify",
                messages=messages,
                max_tokens=300,
                temperature=0.2,
            )
        ).strip()
    except Exception as exc:
        logger.warning("memory.compact.failed", error=str(exc))
        # Caller (store.compact_short) treats any error as a signal to fall
        # back to truncation; re-raise so the caller's existing try/except
        # path runs.
        raise
