"""
LinkedInTavilySearchProvider — recruiter / people search via Tavily.

Scoped query: "{user_query} site:linkedin.com/in"
Env: TAVILY_API_KEY

Per 16-adapters.md §5: TavilyFirecrawlProvider for SEARCH capability.
cost_tier: "vendor_free" (within Tavily free tier quota).

OTel span: rova.adapter.linkedin.search.tavily
"""

from __future__ import annotations

import os
from typing import Any

import structlog
from opentelemetry import trace

from rova_agent.adapters.base import (
    Capability,
    Platform,
    ProviderMeta,
    SearchResult,
    TransientPlatformError,
)

logger = structlog.get_logger(__name__)
tracer = trace.get_tracer("rova-agent")

META = ProviderMeta(name="tavily_search", cost_tier="vendor_free")


class LinkedInTavilySearchProvider:
    """
    Searches for LinkedIn profiles via Tavily with site:linkedin.com/in scoping.

    Results: list[SearchResult(url, name, headline, snippet, recency)]
    """

    meta = META
    platform = Platform.LINKEDIN
    capability_supported: bool = True

    def __init__(
        self,
        *,
        user_id: str,
        tavily_api_key: str | None = None,
    ) -> None:
        self.user_id = user_id
        self._api_key = tavily_api_key or os.environ.get("TAVILY_API_KEY", "")

    async def search(
        self,
        *,
        query: str,
        limit: int = 10,
    ) -> list[SearchResult]:
        with tracer.start_as_current_span(
            "rova.adapter.linkedin.search.tavily",
            attributes={
                "rova.user_id": self.user_id,
                "rova.platform": "linkedin",
                "rova.provider": "tavily",
                "search.query": query,
                "search.limit": limit,
            },
        ) as span:
            if not self._api_key:
                logger.warning("linkedin.search.tavily.no_key", user_id=self.user_id)
                return []

            scoped_query = f"{query} site:linkedin.com/in"

            try:
                # Use tavily-python SDK (already in pyproject.toml)
                from tavily import AsyncTavilyClient  # type: ignore[import]

                client = AsyncTavilyClient(api_key=self._api_key)
                response = await client.search(
                    query=scoped_query,
                    max_results=limit,
                    search_depth="basic",
                )
            except Exception as exc:
                span.record_exception(exc)
                raise TransientPlatformError(f"Tavily search failed: {exc}") from exc

            results: list[SearchResult] = []
            for item in response.get("results", []):
                results.append(
                    SearchResult(
                        url=item.get("url", ""),
                        name=self._extract_name(item),
                        headline=item.get("title", ""),
                        snippet=item.get("content", "")[:300],
                        recency=item.get("published_date"),
                    )
                )

            logger.info(
                "linkedin.search.tavily.done",
                query=query,
                count=len(results),
            )
            span.set_attribute("results_count", len(results))
            return results

    @staticmethod
    def _extract_name(item: dict) -> str | None:
        """Attempt to extract a person name from the Tavily result title."""
        title: str = item.get("title", "")
        # LinkedIn profile titles are typically "First Last - Title | LinkedIn"
        if " - " in title:
            return title.split(" - ")[0].strip()
        if " | " in title:
            return title.split(" | ")[0].strip()
        return title or None

    @classmethod
    def factory(
        cls,
        *,
        user_id: str,
        tavily_api_key: str | None = None,
    ) -> "LinkedInTavilySearchProvider":
        return cls(user_id=user_id, tavily_api_key=tavily_api_key)
