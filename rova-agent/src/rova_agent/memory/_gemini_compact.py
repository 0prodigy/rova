"""
Light LLM summarisation helper for compact_short().

Separated to avoid circular imports between store.py and settings.py.
"""

from __future__ import annotations

import httpx
import json


async def compact_text(raw: str) -> str:
    """
    Use Gemini Flash to summarise a set of short-term memory items.

    Returns the summary string. If the API call fails, the caller falls back
    to truncation — no exception should propagate.
    """
    from rova_agent.settings import get_settings
    settings = get_settings()
    api_key = settings.GEMINI_API_KEY

    url = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"gemini-2.0-flash:generateContent?key={api_key}"
    )
    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {
                        "text": (
                            "Summarise the following agent working memory items into a concise "
                            "paragraph (≤200 words). Keep facts, discard duplication.\n\n"
                            + raw
                        )
                    }
                ],
            }
        ],
        "generationConfig": {"maxOutputTokens": 300, "temperature": 0.2},
    }

    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(url, json=payload)
        resp.raise_for_status()

    data = resp.json()
    return data["candidates"][0]["content"]["parts"][0]["text"].strip()
