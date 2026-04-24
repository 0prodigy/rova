"""
LinkedInZernioProvider — posts, comments, dms, follow via Zernio free tier.

ADR-006: Zernio used only for account connection + posting + messaging.
Analytics NEVER routes here (raises PaidEndpointForbidden if attempted).

DM constraint: LinkedIn API only allows messaging 1st-degree connections.
Cold first-touch returns a deeplink envelope — the user must click "Send in LinkedIn".
"""

from __future__ import annotations

import os
from typing import Any
from uuid import UUID

import structlog
from opentelemetry import trace

from rova_agent.adapters.base import (
    AnalyticsResult,
    Capability,
    CommentResult,
    DmResult,
    FollowResult,
    PaidEndpointForbidden,
    Platform,
    PostResult,
    ProviderMeta,
    SearchResult,
    TransientPlatformError,
)
from rova_agent.adapters.providers.zernio_client import ZernioClient, get_zernio_client_for_user

logger = structlog.get_logger(__name__)
tracer = trace.get_tracer("rova-agent")

# Rate limit: 50 DMs/day per LinkedIn account (platform constraint)
LINKEDIN_DM_DAILY_LIMIT = 50

META = ProviderMeta(name="zernio", cost_tier="vendor_free")

# Capabilities this provider covers (analytics deliberately excluded)
SUPPORTED: frozenset[Capability] = frozenset(
    [Capability.POSTS, Capability.COMMENTS, Capability.DMS, Capability.FOLLOW]
)


class LinkedInZernioProvider:
    """
    Handles LinkedIn posts / comments / DMs / follow via Zernio free endpoints.

    Instantiate with user_id + zernio_account_id (the Zernio-side account ID
    for the user's LinkedIn account).

    pool: asyncpg Pool (None in tests → uses ZERNIO_API_KEY_TEST env var).
    state_store: AdapterStateStore for rate-limit checking.
    """

    meta = META
    platform = Platform.LINKEDIN
    capability_supported: bool = True

    def __init__(
        self,
        *,
        user_id: str,
        zernio_account_id: str,
        pool: Any = None,
        state_store: Any = None,
    ) -> None:
        self.user_id = user_id
        self.zernio_account_id = zernio_account_id
        self._pool = pool
        self._state_store = state_store

    async def _client(self) -> ZernioClient:
        api_key = await get_zernio_client_for_user(self.user_id, self._pool)
        return ZernioClient(api_key)

    # ── Posts ─────────────────────────────────────────────────────────────────

    async def post(
        self,
        *,
        content: str,
        publish_now: bool = True,
        media_urls: list[str] | None = None,
        idempotency_key: str | None = None,
        options: dict | None = None,
    ) -> PostResult:
        with tracer.start_as_current_span(
            "rova.adapter.linkedin.posts.create",
            attributes={"rova.user_id": self.user_id, "rova.platform": "linkedin"},
        ) as span:
            async with await self._client() as zc:
                try:
                    data = await zc.create_post(
                        content=content,
                        platforms=["linkedin"],
                        account_ids=[self.zernio_account_id],
                        publish_now=publish_now,
                        media_urls=media_urls,
                        idempotency_key=idempotency_key,
                    )
                except Exception as exc:
                    span.record_exception(exc)
                    raise TransientPlatformError(str(exc)) from exc

                await self._record_usage("createPost", 0.0)
                return PostResult(
                    platform_post_id=str(data.get("id", "")),
                    url=data.get("url"),
                    scheduled_at=data.get("scheduledAt"),
                )

    # ── Comments ──────────────────────────────────────────────────────────────

    async def comment(
        self,
        *,
        post_id: str,
        text: str,
        idempotency_key: str | None = None,
    ) -> CommentResult:
        with tracer.start_as_current_span(
            "rova.adapter.linkedin.comments.reply",
            attributes={"rova.user_id": self.user_id},
        ) as span:
            async with await self._client() as zc:
                try:
                    data = await zc.reply_to_inbox_post(
                        account_id=self.zernio_account_id,
                        post_id=post_id,
                        text=text,
                        idempotency_key=idempotency_key,
                    )
                except Exception as exc:
                    span.record_exception(exc)
                    raise TransientPlatformError(str(exc)) from exc

                await self._record_usage("replyToInboxPost", 0.0)
                return CommentResult(
                    platform_comment_id=str(data.get("id", ""))
                )

    async def list_comments(self, limit: int = 20) -> list[dict]:
        async with await self._client() as zc:
            return await zc.list_inbox_comments(
                account_id=self.zernio_account_id, limit=limit
            )

    async def private_reply_to_comment(
        self, *, comment_id: str, text: str
    ) -> CommentResult:
        async with await self._client() as zc:
            data = await zc.send_private_reply_to_comment(
                account_id=self.zernio_account_id,
                comment_id=comment_id,
                text=text,
            )
        return CommentResult(platform_comment_id=str(data.get("id", "")))

    # ── DMs ───────────────────────────────────────────────────────────────────

    async def dm(
        self,
        *,
        recipient_id: str,
        text: str,
        is_first_degree: bool = True,
        idempotency_key: str | None = None,
    ) -> DmResult:
        """
        Send a DM to a LinkedIn connection.

        If is_first_degree=False: returns a deeplink envelope per ADR-007
        (cold first-touch; user must click "Send in LinkedIn").
        """
        with tracer.start_as_current_span(
            "rova.adapter.linkedin.dms.send",
            attributes={"rova.user_id": self.user_id},
        ) as span:
            if not is_first_degree:
                # Cold first-touch: deeplink only, no API call
                deeplink = (
                    f"https://www.linkedin.com/messaging/compose/"
                    f"?recipient={recipient_id}"
                )
                logger.info(
                    "linkedin.dm.deeplink_only",
                    user_id=self.user_id,
                    recipient_id=recipient_id,
                )
                return DmResult(deeplink=deeplink, is_deeplink=True)

            # Rate-limit check
            if self._state_store is not None:
                await self._state_store.check_and_increment(
                    platform="linkedin",
                    account_id=self.zernio_account_id,
                    action="dms",
                    limit=LINKEDIN_DM_DAILY_LIMIT,
                )

            async with await self._client() as zc:
                try:
                    data = await zc.send_inbox_message(
                        account_id=self.zernio_account_id,
                        recipient_id=recipient_id,
                        text=text,
                        idempotency_key=idempotency_key,
                    )
                except Exception as exc:
                    span.record_exception(exc)
                    raise TransientPlatformError(str(exc)) from exc

                await self._record_usage("sendInboxMessage", 0.0)
                return DmResult(
                    message_id=str(data.get("id", "")),
                    is_deeplink=False,
                )

    # ── Follow ────────────────────────────────────────────────────────────────

    async def follow(self, *, target_user_id: str) -> FollowResult:
        with tracer.start_as_current_span(
            "rova.adapter.linkedin.follow",
            attributes={"rova.user_id": self.user_id},
        ) as span:
            async with await self._client() as zc:
                try:
                    await zc.follow_user(
                        account_id=self.zernio_account_id,
                        target_user_id=target_user_id,
                    )
                except Exception as exc:
                    span.record_exception(exc)
                    raise TransientPlatformError(str(exc)) from exc

            await self._record_usage("followUser", 0.0)
            return FollowResult(followed=True, target_id=target_user_id)

    async def unfollow(self, *, target_user_id: str) -> FollowResult:
        async with await self._client() as zc:
            await zc.unfollow_user(
                account_id=self.zernio_account_id,
                target_user_id=target_user_id,
            )
        await self._record_usage("unfollowUser", 0.0)
        return FollowResult(followed=False, target_id=target_user_id)

    # ── Analytics (FORBIDDEN — routes to Apify, not Zernio) ──────────────────

    async def analytics(self, **_: Any) -> AnalyticsResult:
        raise PaidEndpointForbidden(
            "getLinkedInAggregateAnalytics — use LinkedInApifyAnalyticsProvider instead"
        )

    # ── Search (FORBIDDEN — routes to Tavily, not Zernio) ────────────────────

    async def search(self, **_: Any) -> list[SearchResult]:
        raise PaidEndpointForbidden(
            "LinkedIn people search not available via Zernio. "
            "Use LinkedInTavilySearchProvider."
        )

    # ── Internal helpers ──────────────────────────────────────────────────────

    async def _record_usage(self, action: str, cost_usd: float) -> None:
        """Write a usage_events row for auditing. Silently skips if pool is None."""
        if self._pool is None:
            return
        import uuid as _uuid
        try:
            async with self._pool.acquire() as conn:
                await conn.execute(
                    """
                    INSERT INTO usage_events
                        (id, user_id, model, provider, category, cost_usd,
                         prompt_tokens, completion_tokens, total_tokens)
                    VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 0)
                    """,
                    str(_uuid.uuid4()),
                    self.user_id,
                    action,
                    "zernio",
                    "zernio_call",
                    cost_usd,
                )
        except Exception as exc:
            logger.warning("linkedin_zernio.usage_write_failed", error=str(exc))

    @classmethod
    def factory(
        cls,
        *,
        user_id: str,
        zernio_account_id: str,
        pool: Any = None,
        state_store: Any = None,
    ) -> "LinkedInZernioProvider":
        return cls(
            user_id=user_id,
            zernio_account_id=zernio_account_id,
            pool=pool,
            state_store=state_store,
        )
