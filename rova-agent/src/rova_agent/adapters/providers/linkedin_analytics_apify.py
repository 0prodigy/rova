"""
LinkedInApifyAnalyticsProvider — public LinkedIn profile analytics via Apify.

Primary analytics provider for LinkedIn (ADR-006).
Zernio's getLinkedInAggregateAnalytics is a paid endpoint — NEVER used here.

Architecture:
  1. Check Supabase cache table platform_adapters_state for (account_id, window).
     Cache TTL: 30 days.
  2. Cache hit → return cached AnalyticsResult immediately.
  3. Cache miss → call Apify "data-slayer/linkedin-profile-scraper" actor.
  4. Parse actor output → AnalyticsResult.
  5. Write result to cache.
  6. On Apify quota exhaustion → raise CapabilityDegraded (caller falls back to joeyism).

Env: APIFY_TOKEN (required for live calls).
Cost: ~$0.02–0.05 per profile extract, within $5/month free tier.
OTel span: rova.adapter.linkedin.analytics.apify
"""

from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import structlog
from opentelemetry import trace

from rova_agent.adapters.base import (
    AnalyticsResult,
    Capability,
    CapabilityDegraded,
    Platform,
    ProviderMeta,
)

logger = structlog.get_logger(__name__)
tracer = trace.get_tracer("rova-agent")

META = ProviderMeta(name="apify_linkedin", cost_tier="our_compute")

APIFY_BASE = "https://api.apify.com/v2"
APIFY_ACTOR_ID = "data-slayer/linkedin-profile-scraper"
CACHE_TTL_DAYS = 30


class LinkedInApifyAnalyticsProvider:
    """
    Fetches public LinkedIn profile analytics via Apify.

    pool: asyncpg Pool for cache reads/writes (None → no cache, always hits Apify).
    apify_token: Apify API token (defaults to APIFY_TOKEN env var).
    """

    meta = META
    platform = Platform.LINKEDIN
    capability_supported: bool = True

    def __init__(
        self,
        *,
        user_id: str,
        pool: Any = None,
        apify_token: str | None = None,
    ) -> None:
        self.user_id = user_id
        self._pool = pool
        self._token = apify_token or os.environ.get("APIFY_TOKEN", "")

    # ── Main entry point ──────────────────────────────────────────────────────

    async def analytics(
        self,
        *,
        account_id: str,
        linkedin_url: str,
        window_days: int = 30,
    ) -> AnalyticsResult:
        with tracer.start_as_current_span(
            "rova.adapter.linkedin.analytics.apify",
            attributes={
                "rova.user_id": self.user_id,
                "rova.platform": "linkedin",
                "rova.provider": "apify",
                "linkedin.account_id": account_id,
            },
        ) as span:
            # 1. Try cache
            cached = await self._get_cache(account_id, window_days)
            if cached is not None:
                logger.info(
                    "linkedin.analytics.cache_hit",
                    account_id=account_id,
                    source="apify",
                )
                span.set_attribute("cache_hit", True)
                return cached

            span.set_attribute("cache_hit", False)

            # 2. Call Apify
            if not self._token:
                logger.warning(
                    "linkedin.analytics.apify.no_token",
                    user_id=self.user_id,
                )
                raise CapabilityDegraded(
                    "APIFY_TOKEN not set; LinkedIn analytics unavailable"
                )

            try:
                raw = await self._call_apify(linkedin_url)
            except CapabilityDegraded:
                raise
            except Exception as exc:
                span.record_exception(exc)
                raise CapabilityDegraded(
                    f"Apify actor call failed: {exc}"
                ) from exc

            # 3. Parse
            result = self._parse_apify(raw, account_id=account_id, window_days=window_days)

            # 4. Cache
            await self._set_cache(account_id, window_days, result)

            # 5. Record usage (Apify = paid)
            await self._record_usage(account_id)

            return result

    # ── Apify call ────────────────────────────────────────────────────────────

    async def _call_apify(self, linkedin_url: str) -> dict:
        """Run the Apify actor synchronously (waits for finish, max 120s)."""
        async with httpx.AsyncClient(timeout=120.0) as client:
            # Start actor run
            run_resp = await client.post(
                f"{APIFY_BASE}/acts/{APIFY_ACTOR_ID}/runs",
                params={"token": self._token, "waitForFinish": "120"},
                json={
                    "startUrls": [{"url": linkedin_url}],
                    "maxItems": 1,
                },
            )
            if run_resp.status_code == 429:
                raise CapabilityDegraded("Apify quota exhausted (HTTP 429)")
            if run_resp.status_code == 402:
                raise CapabilityDegraded("Apify payment required — free tier exhausted")
            run_resp.raise_for_status()

            run_data = run_resp.json().get("data", {})
            dataset_id = run_data.get("defaultDatasetId")
            if not dataset_id:
                raise CapabilityDegraded("Apify run returned no dataset ID")

            # Fetch dataset items
            items_resp = await client.get(
                f"{APIFY_BASE}/datasets/{dataset_id}/items",
                params={"token": self._token, "format": "json"},
            )
            items_resp.raise_for_status()
            items = items_resp.json()

            if not items:
                raise CapabilityDegraded("Apify returned empty dataset for LinkedIn profile")

            return items[0]

    # ── Parsing ───────────────────────────────────────────────────────────────

    def _parse_apify(
        self, raw: dict, *, account_id: str, window_days: int
    ) -> AnalyticsResult:
        return AnalyticsResult(
            account_id=account_id,
            window_days=window_days,
            followers=raw.get("followerCount") or raw.get("follower_count"),
            impressions=None,  # not available from public profile
            engagements=None,  # not available from public profile
            posts_count=None,
            top_posts=[],
            unavailable=False,
            fetched_at=datetime.now(timezone.utc).isoformat(),
            source="apify",
        )

    # ── Cache ─────────────────────────────────────────────────────────────────

    def _cache_key(self, account_id: str, window_days: int) -> str:
        return f"linkedin:{account_id}:w{window_days}"

    async def _get_cache(
        self, account_id: str, window_days: int
    ) -> AnalyticsResult | None:
        if self._pool is None:
            return None
        try:
            async with self._pool.acquire() as conn:
                row = await conn.fetchrow(
                    """
                    SELECT state_value, expires_at
                    FROM platform_adapters_state
                    WHERE cache_key = $1 AND user_id = $2
                    """,
                    self._cache_key(account_id, window_days),
                    self.user_id,
                )
            if row is None:
                return None
            if row["expires_at"] < datetime.now(timezone.utc):
                return None
            data = json.loads(row["state_value"])
            return AnalyticsResult(**data)
        except Exception as exc:
            logger.warning("apify.cache_read_failed", error=str(exc))
            return None

    async def _set_cache(
        self, account_id: str, window_days: int, result: AnalyticsResult
    ) -> None:
        if self._pool is None:
            return
        try:
            expires_at = datetime.now(timezone.utc) + timedelta(days=CACHE_TTL_DAYS)
            async with self._pool.acquire() as conn:
                await conn.execute(
                    """
                    INSERT INTO platform_adapters_state
                        (id, user_id, cache_key, state_value, expires_at, updated_at)
                    VALUES ($1, $2, $3, $4, $5, NOW())
                    ON CONFLICT (user_id, cache_key) DO UPDATE
                        SET state_value = EXCLUDED.state_value,
                            expires_at  = EXCLUDED.expires_at,
                            updated_at  = NOW()
                    """,
                    str(uuid.uuid4()),
                    self.user_id,
                    self._cache_key(account_id, window_days),
                    result.model_dump_json(),
                    expires_at,
                )
        except Exception as exc:
            logger.warning("apify.cache_write_failed", error=str(exc))

    # ── Usage event ───────────────────────────────────────────────────────────

    async def _record_usage(self, account_id: str) -> None:
        if self._pool is None:
            return
        try:
            async with self._pool.acquire() as conn:
                await conn.execute(
                    """
                    INSERT INTO usage_events
                        (id, user_id, model, provider, category, cost_usd,
                         prompt_tokens, completion_tokens, total_tokens)
                    VALUES ($1, $2, 'apify-actor', 'apify', 'scraper_call', 0.03, 0, 0, 0)
                    """,
                    str(uuid.uuid4()),
                    self.user_id,
                )
        except Exception as exc:
            logger.warning("apify.usage_write_failed", error=str(exc))

    @classmethod
    def factory(
        cls,
        *,
        user_id: str,
        pool: Any = None,
        apify_token: str | None = None,
    ) -> "LinkedInApifyAnalyticsProvider":
        return cls(user_id=user_id, pool=pool, apify_token=apify_token)
