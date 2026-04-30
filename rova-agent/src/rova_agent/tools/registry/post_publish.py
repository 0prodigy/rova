"""
rova_agent.tools.registry.post_publish — publish a creator_post to a platform.

ADR-031 (capability doctrine): every call returns a `copy_payload`. If no
platform OAuth/automation is connected for the platform, automated send is
skipped and the user receives a copy-content card with the body + per-platform
compose URL. **Loud failure** when an automated path is attempted and fails —
no silent degradation.

Today the actual automated send is a stub: this product currently has no
platform OAuth wiring (P5). The "browser-use Playwright copy-paste-and-publish"
path is reachable via the existing playwright tools, but enabling it
unprompted would violate the loud-fail rule. This tool therefore:

  - ALWAYS returns a `copy_payload` (success path of the universal fallback).
  - Marks `automated_attempted=False` and `connect_provider` accelerator card
    fields when no automation is available for the platform.
  - When `mode='automated'` is passed, returns ok=False + loud reason so
    the caller surfaces the operator alert.
"""

from __future__ import annotations

from typing import Any, Type
from urllib.parse import quote_plus

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

logger = structlog.get_logger(__name__)

SCHEMA_VERSION = "v1"

# Per-platform native compose URLs that pre-fill the body where the platform
# supports it. These are the public, stable web compose endpoints.
PLATFORM_COMPOSE_URL: dict[str, str] = {
    "linkedin":  "https://www.linkedin.com/feed/?shareActive=true&text={body}",
    "x":         "https://x.com/intent/post?text={body}",
    # Instagram, TikTok, YouTube don't have stable share-text URLs from web —
    # we fall back to the platform's main upload entry point.
    "instagram": "https://www.instagram.com/",
    "tiktok":    "https://www.tiktok.com/upload",
    "threads":   "https://www.threads.net/intent/post?text={body}",
    "youtube":   "https://studio.youtube.com/",
    "bluesky":   "https://bsky.app/intent/compose?text={body}",
    "reddit":    "https://www.reddit.com/submit?title={body}",
}


class PostPublishArgs(BaseModel):
    platform: str = Field(..., description="Target platform key.")
    body: str = Field(..., description="Final post body (already cap-enforced).")
    hashtags: list[str] = Field(default_factory=list)
    mode: str = Field(
        default="copy",
        description="'copy' for fallback card, 'automated' to attempt direct send.",
    )


def _compose_url(platform: str, body: str, hashtags: list[str]) -> str:
    full = body.strip()
    if hashtags:
        full = full + "\n\n" + " ".join(f"#{h.lstrip('#')}" for h in hashtags)
    template = PLATFORM_COMPOSE_URL.get(platform)
    if not template:
        return ""
    if "{body}" in template:
        return template.replace("{body}", quote_plus(full))
    return template


class Tool(BaseTool):
    """Publish (or stage copy-content for) a creator_post."""

    name: str = "post_publish"
    description: str = (
        "Stage a post for the user to copy-paste-publish, or attempt automated send "
        "if a platform adapter is connected. Always returns a copy_payload (ADR-031)."
    )
    args_schema: Type[BaseModel] = PostPublishArgs
    category: str = "registry"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> Any:  # type: ignore[override]
        raise NotImplementedError("async-only")

    async def _arun(  # type: ignore[override]
        self,
        platform: str,
        body: str,
        hashtags: list[str] | None = None,
        mode: str = "copy",
        *,
        run_id: str = "post-publish-anon",
        user_id: str = "post-publish-anon",
        **kwargs: Any,
    ) -> dict[str, Any]:
        tags = hashtags or []
        compose_url = _compose_url(platform, body, tags)
        full_text = body if not tags else (
            body + "\n\n" + " ".join(f"#{h.lstrip('#')}" for h in tags)
        )
        copy_payload = {
            "platform": platform,
            "body": full_text,
            "compose_url": compose_url,
            "instructions": (
                f"Open {compose_url or platform} and paste the body above. "
                "Click I sent it once it's live."
            ),
        }

        # Automated mode: no platform adapter is wired today. Loud-fail per ADR-031.
        if mode == "automated":
            logger.warning(
                "post_publish.automated_unavailable",
                platform=platform,
                reason="no platform adapter connected (P5)",
            )
            return {
                "schema_version": SCHEMA_VERSION,
                "ok": False,
                "automated_attempted": True,
                "reason": (
                    f"automated send not available for {platform}: no adapter "
                    "connected. Falling back to copy_payload."
                ),
                "copy_payload": copy_payload,
                "connect_provider": {
                    "platform": platform,
                    "label": f"Connect {platform.capitalize()} to auto-publish",
                    "kind": "accelerator",
                },
            }

        return {
            "schema_version": SCHEMA_VERSION,
            "ok": True,
            "automated_attempted": False,
            "copy_payload": copy_payload,
            "connect_provider": {
                "platform": platform,
                "label": f"Connect {platform.capitalize()} to auto-publish",
                "kind": "accelerator",
            },
        }


__all__ = ["Tool", "PostPublishArgs", "PLATFORM_COMPOSE_URL"]
