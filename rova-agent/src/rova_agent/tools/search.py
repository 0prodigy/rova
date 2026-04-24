"""
Tool: search_recruiters, fetch_recruiter_profile

search_recruiters → LinkedInTavilySearchProvider (Tavily scoped to LinkedIn)
fetch_recruiter_profile → Apify Actor (cached 24 h via agent_memory_long
  or a simple DB-backed TTL cache keyed on URL SHA-256)

Per brief 22, LinkedIn playbook §4 (high-signal targeting heuristics),
and ADR-006 (provider-pluggable adapters).
"""

from __future__ import annotations

import hashlib
import json
import time
from datetime import datetime, timezone
from typing import Any

import httpx
import structlog

from rova_agent.tools.common import TOOL_HOOKS, assert_user_id
from rova_agent.tools.types import RecruiterCandidate, RecruiterFilters, RecruiterProfile

try:
    from agno.tools import tool  # type: ignore[import-untyped]
except ImportError:  # pragma: no cover — agno not installed in CI baseline
    def tool(**_kw):  # type: ignore[misc]
        def _decorator(fn):
            return fn
        return _decorator

logger = structlog.get_logger(__name__)

# Apify actor for LinkedIn profile scraping (public actor, no account required)
_APIFY_ACTOR_URL = (
    "https://api.apify.com/v2/acts/curious_coder~linkedin-profile-scraper/run-sync-get-dataset-items"
)
_PROFILE_CACHE_TTL_SECONDS = 86400  # 24 h


# ── Helper: build signal score from Tavily result ────────────────────────


def _score_result(result: dict[str, Any]) -> float:
    """
    Heuristic signal score [0, 1] from a Tavily search result.
    Factors: recency (URL freshness), keyword match, LinkedIn-specific signals.
    """
    score: float = 0.0

    # Relevance score from Tavily (0–1)
    score += float(result.get("score", 0)) * 0.5

    # Boost if result is from linkedin.com/in/ (profile page)
    url = result.get("url", "")
    if "linkedin.com/in/" in url:
        score += 0.3

    # Boost if snippet mentions recent activity keywords
    snippet = (result.get("content") or "").lower()
    for kw in ("hiring", "recruiter", "talent", "posted", "looking for"):
        if kw in snippet:
            score += 0.04
            break

    return round(min(score, 1.0), 3)


# ── Tool 1: search_recruiters ─────────────────────────────────────────────


@tool(
    name="search_recruiters",
    description=(
        "Search LinkedIn for recruiter candidates matching a query and optional filters. "
        "Routes to LinkedInTavilySearchProvider. Returns up to `limit` RecruiterCandidate objects."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def search_recruiters(
    user_id: str,
    query: str,
    filters: RecruiterFilters | None = None,
    limit: int = 10,
) -> list[RecruiterCandidate]:
    """Search LinkedIn recruiters via Tavily scoped to linkedin.com.

    Args:
        user_id: Rova user id (must match session user_id).
        query: Free-text recruiter search query.
        filters: Optional structured filters (company_size, seniority, industry).
        limit: Maximum number of results to return (1-50).

    Returns:
        List of RecruiterCandidate objects sorted by signal_score descending.
    """
    assert_user_id("search_recruiters", user_id)

    from rova_agent.settings import get_settings
    settings = get_settings()

    api_key = settings.TAVILY_API_KEY
    if not api_key:
        raise RuntimeError(
            "TAVILY_API_KEY not configured — set it in .env to enable recruiter search"
        )

    # Build enriched query with filters
    enriched_query = query
    if filters:
        if filters.seniority:
            enriched_query += f" {filters.seniority}"
        if filters.industry:
            enriched_query += f" {filters.industry}"
        if filters.company_size:
            enriched_query += f" company size {filters.company_size}"

    enriched_query += " site:linkedin.com/in recruiter"

    payload = {
        "query": enriched_query,
        "max_results": min(limit * 2, 50),  # over-fetch to allow filtering
        "include_domains": ["linkedin.com"],
        "search_depth": "advanced",
        "include_raw_content": False,
    }

    logger.info("search_recruiters.tavily_request", query=enriched_query, limit=limit)

    async with httpx.AsyncClient(timeout=20.0) as client:
        resp = await client.post(
            "https://api.tavily.com/search",
            json=payload,
            headers={"Authorization": f"Bearer {api_key}"},
        )
        resp.raise_for_status()
        data = resp.json()

    results: list[dict[str, Any]] = data.get("results", [])
    candidates: list[RecruiterCandidate] = []

    for r in results:
        url = r.get("url", "")
        if "linkedin.com/in/" not in url:
            continue

        # Parse name from URL path (heuristic: last segment of /in/<name>)
        try:
            slug = url.split("linkedin.com/in/")[1].split("/")[0].split("?")[0]
            name = slug.replace("-", " ").title()
        except IndexError:
            name = "Unknown"

        headline = (r.get("title") or "").replace(" | LinkedIn", "").strip()
        content = r.get("content") or ""
        signal_score = _score_result(r)

        candidates.append(
            RecruiterCandidate(
                name=name,
                url=url,
                headline=headline,
                mutual_connections_estimate=0,  # Tavily can't supply this
                recent_activity_timestamp=None,
                signal_score=signal_score,
            )
        )

        if len(candidates) >= limit:
            break

    candidates.sort(key=lambda c: c.signal_score, reverse=True)
    logger.info("search_recruiters.done", count=len(candidates))
    return candidates


# ── Tool 2: fetch_recruiter_profile ──────────────────────────────────────


@tool(
    name="fetch_recruiter_profile",
    description=(
        "Fetch detailed LinkedIn profile for a recruiter URL using Apify scraper. "
        "Results are cached for 24 hours keyed on URL hash."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def fetch_recruiter_profile(
    user_id: str,
    url: str,
) -> RecruiterProfile:
    """Fetch recruiter LinkedIn profile via Apify (cached 24 h).

    Args:
        user_id: Rova user id (must match session user_id).
        url: LinkedIn profile URL (linkedin.com/in/<slug>).

    Returns:
        RecruiterProfile with headline, about, recent_posts[:5], posted_role_recently.
    """
    assert_user_id("fetch_recruiter_profile", user_id)

    # Check DB-backed TTL cache first
    cached = await _get_cached_profile(url)
    if cached is not None:
        logger.info("fetch_recruiter_profile.cache_hit", url=url)
        return cached

    from rova_agent.settings import get_settings
    settings = get_settings()

    apify_token = getattr(settings, "APIFY_API_TOKEN", None)
    if not apify_token:
        # Graceful degradation: return a minimal profile with a warning
        logger.warning(
            "fetch_recruiter_profile.apify_not_configured",
            hint="Set APIFY_API_TOKEN in .env for full profile scraping",
        )
        return RecruiterProfile(
            url=url,
            headline="(profile scraping unavailable — set APIFY_API_TOKEN)",
            about="",
            recent_posts=[],
            posted_role_recently=False,
        )

    logger.info("fetch_recruiter_profile.apify_request", url=url)

    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.post(
            _APIFY_ACTOR_URL,
            params={"token": apify_token},
            json={"startUrls": [{"url": url}], "proxyConfiguration": {"useApifyProxy": True}},
        )
        resp.raise_for_status()
        items: list[dict[str, Any]] = resp.json()

    if not items:
        raise RuntimeError(f"Apify returned no results for profile URL: {url}")

    item = items[0]
    posts_raw: list[Any] = item.get("posts", []) or []
    recent_posts: list[str] = []
    for p in posts_raw[:5]:
        text = p.get("text") or p.get("content") or ""
        if text:
            recent_posts.append(str(text)[:500])

    # Detect if they posted about an open role recently (heuristic)
    role_keywords = {"hiring", "open role", "we're looking", "job", "apply now", "position"}
    posted_role_recently = any(
        any(kw in (p.lower()) for kw in role_keywords) for p in recent_posts
    )

    profile = RecruiterProfile(
        url=url,
        headline=item.get("headline") or item.get("title") or "",
        about=item.get("summary") or item.get("about") or "",
        recent_posts=recent_posts,
        posted_role_recently=posted_role_recently,
    )

    await _cache_profile(url, profile)
    return profile


# ── Cache helpers ─────────────────────────────────────────────────────────


def _url_hash(url: str) -> str:
    return hashlib.sha256(url.encode()).hexdigest()


async def _get_cached_profile(url: str) -> RecruiterProfile | None:
    """Return cached profile if fresh (< 24 h), else None."""
    try:
        from rova_agent.db import get_pool
        pool = await get_pool()
        url_hash = _url_hash(url)
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                SELECT content, created_at
                FROM   agent_memory_long
                WHERE  kind = 'profile_cache'
                  AND  attribution = $1
                ORDER  BY created_at DESC
                LIMIT  1
                """,
                url_hash,
            )
        if row is None:
            return None
        age = (datetime.now(timezone.utc) - row["created_at"].replace(tzinfo=timezone.utc)).total_seconds()
        if age > _PROFILE_CACHE_TTL_SECONDS:
            return None
        return RecruiterProfile.model_validate_json(row["content"])
    except Exception as exc:
        logger.warning("profile_cache.read_failed", error=str(exc))
        return None


async def _cache_profile(url: str, profile: RecruiterProfile) -> None:
    """Write profile JSON to agent_memory_long as a cache entry."""
    try:
        import uuid as _uuid
        from rova_agent.db import get_pool
        pool = await get_pool()
        url_hash = _url_hash(url)
        async with pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO agent_memory_long
                    (id, user_id, kind, content, attribution, embedding, created_at)
                VALUES
                    ($1, 'system', 'profile_cache', $2, $3, NULL, now())
                ON CONFLICT DO NOTHING
                """,
                str(_uuid.uuid4()),
                profile.model_dump_json(),
                url_hash,
            )
    except Exception as exc:
        logger.warning("profile_cache.write_failed", error=str(exc))
