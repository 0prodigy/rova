"""
Thin async HTTP wrapper around the Zernio REST API v1.

Only exposes the free-included endpoints needed by the adapter layer.
Any attempt to call a paid endpoint raises PaidEndpointForbidden immediately.

Per ADR-006: no silent fallback to paid Zernio endpoints.

Auth: per-user zernio_api_key fetched from profiles.zernio_api_key via asyncpg.
Env fallback: ZERNIO_API_KEY_TEST (for E2E tests only).
"""

from __future__ import annotations

import os
from typing import Any
from uuid import UUID

import httpx
import structlog

from rova_agent.adapters.base import PaidEndpointForbidden

logger = structlog.get_logger(__name__)

ZERNIO_BASE = "https://zernio.com/api/v1"

# Endpoints that are Zernio paid-tier — reject immediately.
_PAID_ENDPOINTS: frozenset[str] = frozenset(
    [
        "getLinkedInPostAnalytics",
        "getLinkedInPostReactions",
        "getLinkedInAggregateAnalytics",
        "getLinkedInMentions",
        "getInstagramAccountInsights",
        "getInstagramDemographics",
        "getYouTubeDailyViews",
        "getYouTubeDemographics",
        "getAdAnalytics",
        "getDailyMetrics",
        "getContentDecay",
        "getPostingFrequency",
        "getPostTimeline",
    ]
)


def _check_not_paid(operation: str) -> None:
    if operation in _PAID_ENDPOINTS:
        raise PaidEndpointForbidden(operation)


async def _get_user_zernio_key(user_id: str, pool: Any) -> str:
    """Fetch zernio_api_key from profiles table, falling back to global env."""
    env_fallback = os.environ.get("ZERNIO_API_KEY") or os.environ.get("ZERNIO_API_KEY_TEST") or ""
    if pool is None:
        if not env_fallback:
            raise ValueError("No asyncpg pool and no ZERNIO_API_KEY / ZERNIO_API_KEY_TEST set")
        return env_fallback
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT zernio_api_key FROM profiles WHERE id = $1",
            user_id,
        )
    per_user = row["zernio_api_key"] if row else None
    if per_user:
        return per_user
    if env_fallback:
        return env_fallback
    raise ValueError(f"No Zernio API key set for user {user_id} and no env fallback configured")


class ZernioClient:
    """
    Async Zernio REST client.

    Instantiate per-request or share across a request scope; httpx.AsyncClient
    is created internally and closed on __aexit__.
    """

    def __init__(self, api_key: str, timeout: float = 30.0) -> None:
        self._api_key = api_key
        self._timeout = timeout
        self._client: httpx.AsyncClient | None = None

    async def __aenter__(self) -> "ZernioClient":
        self._client = httpx.AsyncClient(
            base_url=ZERNIO_BASE,
            headers={
                "Authorization": f"Bearer {self._api_key}",
                "Content-Type": "application/json",
            },
            timeout=self._timeout,
        )
        return self

    async def __aexit__(self, *_: Any) -> None:
        if self._client:
            await self._client.aclose()

    def _http(self) -> httpx.AsyncClient:
        if self._client is None:
            raise RuntimeError("ZernioClient must be used as async context manager")
        return self._client

    async def _post(self, path: str, payload: dict) -> dict:
        resp = await self._http().post(path, json=payload)
        resp.raise_for_status()
        return resp.json()

    async def _get(self, path: str, params: dict | None = None) -> dict:
        resp = await self._http().get(path, params=params or {})
        resp.raise_for_status()
        return resp.json()

    # ── Publishing ───────────────────────────────────────────────────────────

    async def create_post(
        self,
        *,
        content: str,
        platforms: list[str],
        account_ids: list[str] | None = None,
        publish_now: bool = True,
        media_urls: list[str] | None = None,
        idempotency_key: str | None = None,
    ) -> dict:
        """createPost — multi-platform publish. Cost-tier: vendor_free."""
        _check_not_paid("createPost")
        payload: dict[str, Any] = {
            "content": content,
            "platforms": platforms,
            "publishNow": publish_now,
        }
        if account_ids:
            payload["accountIds"] = account_ids
        if media_urls:
            payload["mediaUrls"] = media_urls

        headers = {}
        if idempotency_key:
            headers["X-Idempotency-Key"] = idempotency_key

        resp = await self._http().post("/posts", json=payload, headers=headers)
        resp.raise_for_status()
        data = resp.json()
        logger.info("zernio.create_post", platforms=platforms, post_id=data.get("id"))
        return data

    async def delete_post(self, post_id: str) -> None:
        """deletePost — remove a scheduled/published post."""
        _check_not_paid("deletePost")
        resp = await self._http().delete(f"/posts/{post_id}")
        resp.raise_for_status()

    # ── Inbox / DMs ──────────────────────────────────────────────────────────

    async def send_inbox_message(
        self,
        *,
        account_id: str,
        recipient_id: str,
        text: str,
        idempotency_key: str | None = None,
    ) -> dict:
        """sendInboxMessage — DM to an existing 1st-degree connection."""
        _check_not_paid("sendInboxMessage")
        payload = {
            "accountId": account_id,
            "recipientId": recipient_id,
            "message": text,
        }
        headers = {}
        if idempotency_key:
            headers["X-Idempotency-Key"] = idempotency_key

        resp = await self._http().post("/inbox/messages", json=payload, headers=headers)
        resp.raise_for_status()
        data = resp.json()
        logger.info("zernio.send_message", account_id=account_id, recipient_id=recipient_id)
        return data

    # ── Comments ─────────────────────────────────────────────────────────────

    async def list_inbox_comments(
        self, *, account_id: str, limit: int = 20
    ) -> list[dict]:
        """listInboxComments — free endpoint."""
        _check_not_paid("listInboxComments")
        data = await self._get("/inbox/comments", {"accountId": account_id, "limit": limit})
        return data.get("items", [])

    async def reply_to_inbox_post(
        self,
        *,
        account_id: str,
        post_id: str,
        text: str,
        idempotency_key: str | None = None,
    ) -> dict:
        """replyToInboxPost."""
        _check_not_paid("replyToInboxPost")
        payload = {"accountId": account_id, "postId": post_id, "text": text}
        headers = {}
        if idempotency_key:
            headers["X-Idempotency-Key"] = idempotency_key
        resp = await self._http().post("/inbox/comments/reply", json=payload, headers=headers)
        resp.raise_for_status()
        return resp.json()

    async def send_private_reply_to_comment(
        self,
        *,
        account_id: str,
        comment_id: str,
        text: str,
    ) -> dict:
        """sendPrivateReplyToComment."""
        _check_not_paid("sendPrivateReplyToComment")
        payload = {"accountId": account_id, "commentId": comment_id, "text": text}
        resp = await self._http().post("/inbox/comments/private-reply", json=payload)
        resp.raise_for_status()
        return resp.json()

    # ── Follow ───────────────────────────────────────────────────────────────

    async def follow_user(self, *, account_id: str, target_user_id: str) -> dict:
        """followUser."""
        _check_not_paid("followUser")
        payload = {"accountId": account_id, "targetUserId": target_user_id}
        resp = await self._http().post("/social/follow", json=payload)
        resp.raise_for_status()
        return resp.json()

    async def unfollow_user(self, *, account_id: str, target_user_id: str) -> dict:
        """unfollowUser."""
        _check_not_paid("unfollowUser")
        payload = {"accountId": account_id, "targetUserId": target_user_id}
        resp = await self._http().post("/social/unfollow", json=payload)
        resp.raise_for_status()
        return resp.json()

    # ── Usage / quota ────────────────────────────────────────────────────────

    async def get_usage_stats(self) -> dict:
        """getUsageStats — our own Zernio API quota usage."""
        _check_not_paid("getUsageStats")
        return await self._get("/usage/stats")

    # ── Account management ───────────────────────────────────────────────────

    async def list_accounts(self) -> list[dict]:
        _check_not_paid("listAccounts")
        data = await self._get("/accounts")
        return data.get("accounts", [])

    async def get_account_health(self, account_id: str) -> dict:
        _check_not_paid("getAccountHealth")
        return await self._get(f"/accounts/{account_id}/health")


# ── Factory helper ────────────────────────────────────────────────────────────

async def get_zernio_client_for_user(user_id: str, pool: Any) -> str:
    """Fetch API key for user and return it (caller wraps ZernioClient with it)."""
    return await _get_user_zernio_key(user_id, pool)
