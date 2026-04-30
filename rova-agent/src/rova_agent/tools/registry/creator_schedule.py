"""
rova_agent.tools.registry.creator_schedule — persist a scheduled creator_post.

Used by the `creator_schedule_post` goal kind. Inserts (or updates) a row in
`public.creator_posts` with status='scheduled' and `scheduled_for=<future ts>`.

Returns the persisted row id + a copy_payload (the LangGraph hitl_composer
node turns it into a confirmation card via post_publish on the way to
approval). Never raises on user-input errors; returns a structured
{ok:false,reason:...} payload on DB / RLS failures so the agent can recover.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

from rova_agent.db import get_pool

logger = structlog.get_logger(__name__)

SCHEMA_VERSION = "v1"


class CreatorScheduleArgs(BaseModel):
    user_id: str = Field(..., description="Owner user_id (RLS scope).")
    platform: str = Field(..., description="Target platform key (e.g. 'linkedin').")
    body: str = Field(..., description="Final post body (already cap-enforced).")
    scheduled_for: str = Field(
        ...,
        description="ISO-8601 timestamp (UTC). Must be in the future.",
    )
    hashtags: list[str] = Field(default_factory=list)
    voice_profile_id: str | None = Field(
        default=None,
        description="Optional FK into brand_voice_profiles.",
    )
    source_run_id: str | None = Field(
        default=None,
        description="Optional FK back to the agent_run that created this post.",
    )


def _parse_iso(ts: str) -> datetime | None:
    try:
        # Tolerate trailing 'Z'
        if ts.endswith("Z"):
            ts = ts[:-1] + "+00:00"
        dt = datetime.fromisoformat(ts)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


class Tool(BaseTool):
    """Persist a creator_post row with status='scheduled'."""

    name: str = "creator_schedule"
    description: str = (
        "Persist a scheduled creator_post (status='scheduled', scheduled_for=<ts>). "
        "Returns the row id + copy_payload."
    )
    args_schema: Type[BaseModel] = CreatorScheduleArgs
    category: str = "registry"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> Any:  # type: ignore[override]
        raise NotImplementedError("async-only")

    async def _arun(  # type: ignore[override]
        self,
        user_id: str,
        platform: str,
        body: str,
        scheduled_for: str,
        hashtags: list[str] | None = None,
        voice_profile_id: str | None = None,
        source_run_id: str | None = None,
        *,
        run_id: str = "creator-schedule-anon",
        **kwargs: Any,
    ) -> dict[str, Any]:
        when = _parse_iso(scheduled_for)
        if when is None:
            return {
                "schema_version": SCHEMA_VERSION,
                "ok": False,
                "reason": f"invalid scheduled_for: {scheduled_for!r}",
            }
        now = datetime.now(timezone.utc)
        if when <= now:
            return {
                "schema_version": SCHEMA_VERSION,
                "ok": False,
                "reason": f"scheduled_for must be in the future (now={now.isoformat()})",
            }

        tags = [t.strip().lstrip("#") for t in (hashtags or []) if t and t.strip()]
        copy_payload = {
            "platform": platform,
            "body": body,
            "scheduled_for": when.isoformat(),
            "hashtags": tags,
        }

        try:
            pool = await get_pool()
            async with pool.acquire() as conn:
                row = await conn.fetchrow(
                    """
                    INSERT INTO public.creator_posts
                      (user_id, voice_profile_id, platform, body, hashtags,
                       status, scheduled_for, copy_payload, source_run_id,
                       created_at, updated_at)
                    VALUES
                      ($1::uuid, $2::uuid, $3, $4, $5,
                       'scheduled', $6, $7::jsonb, $8::uuid,
                       now(), now())
                    RETURNING id, scheduled_for
                    """,
                    user_id,
                    voice_profile_id,
                    platform,
                    body,
                    tags,
                    when,
                    json.dumps(copy_payload),
                    source_run_id or run_id,
                )
        except Exception as exc:
            logger.warning("creator_schedule.db_failed", error=str(exc))
            return {
                "schema_version": SCHEMA_VERSION,
                "ok": False,
                "reason": f"db: {exc}",
            }

        return {
            "schema_version": SCHEMA_VERSION,
            "ok": True,
            "post_id": str(row["id"]),
            "scheduled_for": row["scheduled_for"].isoformat(),
            "platform": platform,
            "copy_payload": copy_payload,
        }


__all__ = ["Tool", "CreatorScheduleArgs"]
