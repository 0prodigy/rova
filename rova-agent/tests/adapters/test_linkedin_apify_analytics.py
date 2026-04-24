"""
Unit tests for LinkedInApifyAnalyticsProvider.

Mocks the Apify HTTP call via pytest-httpx (respx).
Tests:
  - Happy path: returns AnalyticsResult with parsed follower count
  - Cache hit: second call doesn't hit Apify
  - 429 from Apify → CapabilityDegraded
  - No APIFY_TOKEN → CapabilityDegraded
  - Joeyism fallback returns unavailable=True when import fails
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
import pytest_asyncio
import httpx

from rova_agent.adapters.base import CapabilityDegraded
from rova_agent.adapters.providers.linkedin_analytics_apify import (
    APIFY_ACTOR_ID,
    APIFY_BASE,
    LinkedInApifyAnalyticsProvider,
)
from rova_agent.adapters.providers.linkedin_analytics_joeyism import (
    LinkedInJoeyismAnalyticsProvider,
)


# ── Helpers ───────────────────────────────────────────────────────────────────

def _make_provider(apify_token: str = "test-apify-token", pool=None):
    return LinkedInApifyAnalyticsProvider(
        user_id="user-123",
        pool=pool,
        apify_token=apify_token,
    )


# ── Apify happy path (mocked HTTP) ────────────────────────────────────────────

@pytest.mark.asyncio
async def test_apify_happy_path():
    """Analytics returns follower count from Apify actor response."""
    actor_run_resp = {
        "data": {
            "defaultDatasetId": "ds-abc",
            "status": "SUCCEEDED",
        }
    }
    dataset_items = [{"followerCount": 4500, "headline": "Recruiter at Acme"}]

    with patch("httpx.AsyncClient") as MockClient:
        instance = MagicMock()
        instance.__aenter__ = AsyncMock(return_value=instance)
        instance.__aexit__ = AsyncMock(return_value=False)
        MockClient.return_value = instance

        run_resp = MagicMock()
        run_resp.status_code = 200
        run_resp.json.return_value = actor_run_resp
        run_resp.raise_for_status = MagicMock()

        items_resp = MagicMock()
        items_resp.status_code = 200
        items_resp.json.return_value = dataset_items
        items_resp.raise_for_status = MagicMock()

        instance.post = AsyncMock(return_value=run_resp)
        instance.get = AsyncMock(return_value=items_resp)

        provider = _make_provider()
        result = await provider.analytics(
            account_id="acc-1",
            linkedin_url="https://linkedin.com/in/testrecrjuiter",
            window_days=30,
        )

    assert result.followers == 4500
    assert result.unavailable is False
    assert result.source == "apify"
    assert result.account_id == "acc-1"


@pytest.mark.asyncio
async def test_apify_quota_exhausted_raises():
    """HTTP 429 from Apify raises CapabilityDegraded."""
    with patch("httpx.AsyncClient") as MockClient:
        instance = MagicMock()
        instance.__aenter__ = AsyncMock(return_value=instance)
        instance.__aexit__ = AsyncMock(return_value=False)
        MockClient.return_value = instance

        run_resp = MagicMock()
        run_resp.status_code = 429
        instance.post = AsyncMock(return_value=run_resp)

        provider = _make_provider()
        with pytest.raises(CapabilityDegraded, match="quota exhausted"):
            await provider.analytics(
                account_id="acc-1",
                linkedin_url="https://linkedin.com/in/testrecrjuiter",
            )


@pytest.mark.asyncio
async def test_no_apify_token_raises():
    """Missing APIFY_TOKEN raises CapabilityDegraded without HTTP call."""
    provider = _make_provider(apify_token="")
    with pytest.raises(CapabilityDegraded, match="APIFY_TOKEN"):
        await provider.analytics(
            account_id="acc-1",
            linkedin_url="https://linkedin.com/in/testrecrjuiter",
        )


# ── Cache hit ─────────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_cache_hit_skips_apify():
    """Second call returns from cache; Apify is not called again."""
    cached_data = {
        "account_id": "acc-1",
        "window_days": 30,
        "followers": 9999,
        "impressions": None,
        "engagements": None,
        "posts_count": None,
        "top_posts": [],
        "unavailable": False,
        "reason": None,
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "source": "apify",
    }

    mock_pool = MagicMock()
    mock_conn = AsyncMock()
    mock_conn.fetchrow = AsyncMock(
        return_value={
            "state_value": json.dumps(cached_data),
            "expires_at": datetime.now(timezone.utc) + timedelta(days=10),
        }
    )
    mock_pool.acquire = MagicMock(
        return_value=AsyncMock(
            __aenter__=AsyncMock(return_value=mock_conn),
            __aexit__=AsyncMock(return_value=False),
        )
    )

    provider = _make_provider(pool=mock_pool)

    with patch.object(provider, "_call_apify", new_callable=AsyncMock) as mock_apify:
        result = await provider.analytics(
            account_id="acc-1",
            linkedin_url="https://linkedin.com/in/testrecrjuiter",
            window_days=30,
        )

    assert result.followers == 9999
    mock_apify.assert_not_called()


# ── Joeyism fallback ──────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_joeyism_returns_unavailable_when_no_cookie():
    """No li_at cookie → unavailable=True without raising."""
    provider = LinkedInJoeyismAnalyticsProvider(
        user_id="user-abc",
        pool=None,
        li_at_cookie="",
    )
    result = await provider.analytics(
        account_id="acc-1",
        linkedin_url="https://linkedin.com/in/testrecrjuiter",
        window_days=30,
    )
    assert result.unavailable is True
    assert result.reason is not None
    assert "li_at" in result.reason.lower() or "cookie" in result.reason.lower()


@pytest.mark.asyncio
async def test_joeyism_returns_unavailable_on_import_error():
    """Missing linkedin_scraper package → unavailable=True, no crash."""
    provider = LinkedInJoeyismAnalyticsProvider(
        user_id="user-abc",
        pool=None,
        li_at_cookie="dummy-cookie",
    )

    with patch.object(provider, "_scrape", side_effect=ImportError("No module named 'linkedin_scraper'")):
        result = await provider.analytics(
            account_id="acc-1",
            linkedin_url="https://linkedin.com/in/testrecrjuiter",
        )

    assert result.unavailable is True
    assert "linkedin-scraper" in (result.reason or "").lower() or "import" in (result.reason or "").lower()


@pytest.mark.asyncio
async def test_joeyism_returns_unavailable_on_any_error():
    """Any unexpected error → unavailable=True, no crash."""
    provider = LinkedInJoeyismAnalyticsProvider(
        user_id="user-abc",
        pool=None,
        li_at_cookie="dummy-cookie",
    )

    with patch.object(provider, "_scrape", side_effect=RuntimeError("ChromeDriver not found")):
        result = await provider.analytics(
            account_id="acc-2",
            linkedin_url="https://linkedin.com/in/testrecrjuiter",
        )

    assert result.unavailable is True
    assert result.reason is not None
