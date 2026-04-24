"""
E2E test for LinkedInZernioProvider.

Skipped unless ZERNIO_API_KEY_TEST is set in the environment.

What it tests:
  1. Create a draft post (publishNow=False) via createPost
  2. Assert response has an 'id'
  3. Delete the draft post

Run manually:
    ZERNIO_API_KEY_TEST=<key> pytest tests/adapters/test_linkedin_zernio_e2e.py -v
"""

from __future__ import annotations

import os

import pytest
import pytest_asyncio

from rova_agent.adapters.providers.linkedin_analytics_apify import (
    LinkedInApifyAnalyticsProvider,
)
from rova_agent.adapters.providers.linkedin_zernio import LinkedInZernioProvider
from rova_agent.adapters.providers.zernio_client import ZernioClient

pytestmark = pytest.mark.skipif(
    not os.environ.get("ZERNIO_API_KEY_TEST"),
    reason="ZERNIO_API_KEY_TEST not set — skipping E2E",
)


@pytest.fixture()
def api_key() -> str:
    return os.environ["ZERNIO_API_KEY_TEST"]


@pytest.fixture()
def zernio_account_id() -> str:
    # Provide via env or fallback to a placeholder that Zernio sandbox accepts
    return os.environ.get("ZERNIO_ACCOUNT_ID_TEST", "test-account-id")


@pytest.mark.asyncio
async def test_create_and_delete_draft_post(api_key, zernio_account_id):
    """Create a draft LinkedIn post and then delete it."""
    async with ZernioClient(api_key=api_key) as client:
        # Create draft
        post = await client.create_post(
            content="[Rova E2E test draft — safe to delete]",
            platforms=["linkedin"],
            account_ids=[zernio_account_id],
            publish_now=False,
        )

        assert "id" in post, f"Expected 'id' in response, got: {post}"
        post_id = str(post["id"])

        # Cleanup
        await client.delete_post(post_id)


@pytest.mark.asyncio
async def test_provider_factory_creates_instance(api_key, zernio_account_id):
    """Factory produces a usable provider instance."""
    provider = LinkedInZernioProvider.factory(
        user_id="test-user",
        zernio_account_id=zernio_account_id,
        pool=None,
    )
    assert provider.user_id == "test-user"
    assert provider.zernio_account_id == zernio_account_id


@pytest.mark.asyncio
async def test_paid_endpoint_raises(api_key):
    """Attempting a paid endpoint raises PaidEndpointForbidden."""
    from rova_agent.adapters.base import PaidEndpointForbidden
    from rova_agent.adapters.providers.zernio_client import _check_not_paid

    with pytest.raises(PaidEndpointForbidden):
        _check_not_paid("getLinkedInAggregateAnalytics")
