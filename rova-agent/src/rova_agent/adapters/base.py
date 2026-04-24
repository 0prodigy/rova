"""
Adapter base: Capability enum, result models, error taxonomy, ProviderMeta.

ADR-006 / 16-adapters.md — capability-flag provider registry.
Provider implementations live under adapters/providers/.
"""

from __future__ import annotations

from enum import Enum
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


# ── Capability surface (closed set) ──────────────────────────────────────────

class Capability(str, Enum):
    POSTS = "posts"
    COMMENTS = "comments"
    DMS = "dms"
    FOLLOW = "follow"
    ANALYTICS = "analytics"
    SEARCH = "search"


# ── Platform enum ─────────────────────────────────────────────────────────────

class Platform(str, Enum):
    LINKEDIN = "linkedin"
    INSTAGRAM = "instagram"
    FACEBOOK = "facebook"
    TWITTER = "twitter"
    TIKTOK = "tiktok"
    YOUTUBE = "youtube"
    PINTEREST = "pinterest"
    THREADS = "threads"
    BLUESKY = "bluesky"
    REDDIT = "reddit"
    SNAPCHAT = "snapchat"
    TELEGRAM = "telegram"
    WHATSAPP = "whatsapp"
    GOOGLE_BUSINESS = "google_business"


# ── Cost tiers ────────────────────────────────────────────────────────────────

CostTier = Literal["vendor_free", "vendor_paid", "our_compute", "platform_free"]


# ── Provider metadata ─────────────────────────────────────────────────────────

class ProviderMeta(BaseModel):
    name: str
    cost_tier: CostTier


# ── Result models ─────────────────────────────────────────────────────────────

class PostResult(BaseModel):
    platform_post_id: str
    url: str | None = None
    scheduled_at: str | None = None


class CommentResult(BaseModel):
    platform_comment_id: str


class DmResult(BaseModel):
    message_id: str | None = None
    deeplink: str | None = None  # cold-first-touch: open LinkedIn DM in browser
    is_deeplink: bool = False


class FollowResult(BaseModel):
    followed: bool
    target_id: str


class AnalyticsResult(BaseModel):
    account_id: str
    window_days: int
    followers: int | None = None
    impressions: int | None = None
    engagements: int | None = None
    posts_count: int | None = None
    top_posts: list[dict] = Field(default_factory=list)
    unavailable: bool = False
    reason: str | None = None
    fetched_at: str | None = None
    source: str | None = None


class SearchResult(BaseModel):
    url: str
    name: str | None = None
    headline: str | None = None
    snippet: str | None = None
    recency: str | None = None


# ── Error taxonomy ────────────────────────────────────────────────────────────

class AdapterError(Exception):
    """Base for all adapter errors."""


class CapabilityMissing(AdapterError):
    """(platform, capability) pair has no registered provider."""


class CapabilityDegraded(AdapterError):
    """Provider returned partial/degraded data; agent should pause step for user action."""


class RateLimitExceeded(AdapterError):
    """Per-platform daily action limit hit."""

    def __init__(self, platform: str, action: str, limit: int) -> None:
        self.platform = platform
        self.action = action
        self.limit = limit
        super().__init__(f"Rate limit {limit} exceeded for {platform}/{action}")


class PlatformComingSoon(AdapterError):
    """Platform registered as coming_soon=True; no providers available."""


class AuthExpired(AdapterError):
    """Platform auth token has expired; sets insights_status='needs_reconnect'."""


class TransientPlatformError(AdapterError):
    """Recoverable platform error; Inngest should retry."""


class PermanentPlatformError(AdapterError):
    """Non-recoverable platform error (e.g. post deleted, account banned)."""


class PaidEndpointForbidden(AdapterError):
    """
    A paid platform endpoint was attempted without an ADR approving it.

    Per ADR-006 §fallback and ADR-021: paid vendor endpoints are never on
    the required path. File an ADR with cost modelling before enabling.
    """

    def __init__(self, endpoint: str) -> None:
        self.endpoint = endpoint
        super().__init__(
            f"Paid endpoint '{endpoint}' is forbidden by ADR-006/ADR-021. "
            "File an ADR with cost modelling before using paid analytics."
        )
