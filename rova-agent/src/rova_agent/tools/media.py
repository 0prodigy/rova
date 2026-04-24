"""
Tool: generate_media_asset — agent-invoked image/video generation.

Ticket: T-W5-03b.
Design: mirrors T-W5-03a's Next.js `/api/media/generate` route, but runs inside
the Python agent so the content-production node can attach media to drafts
without a round-trip through Next.js.

Flow:
  1. Guardrail (kind + tier).
  2. Quota check (counts media_assets rows today; video cap is duration-seconds).
  3. Direct fal.ai call via `fal-client` pypi package (lazy-imported so tests
     that don't install it still load this module).
  4. Download result → upload to Supabase Storage (`rova-media` bucket).
  5. Insert media_assets row with run_id set.
  6. Insert usage_events row (cost=0 on failure).
  7. Return {asset_id, signed_url, kind, cost_usd}.

On quota breach:  returns {"status": "quota_exceeded", ...}. The content-act
node falls back to posting text-only and writes an observation.

On tier lockout (Launch + video): returns {"status": "tier_upgrade_required"}.
Caller should prefer image fallback.

See also `agent-workspace/04-decisions/ADR-011-media-generation-stack.md`.
"""

from __future__ import annotations

import json as _json
import mimetypes
import os
import uuid
from datetime import datetime, timezone
from typing import Any, Literal

import httpx
import structlog

from rova_agent.tools.common import TOOL_HOOKS, assert_user_id

# T-P0: agno removed (ADR-020). tool() is a no-op decorator; P2+ will replace
# with LangGraph tool integration.
def tool(**_kw):  # type: ignore[misc]
    def _decorator(fn):
        return fn
    return _decorator

logger = structlog.get_logger(__name__)


# ── Model + cost table ────────────────────────────────────────────────────
# Mirrors app/src/lib/media/fal.ts + types.ts. Any cost change must land in
# both places AND in `agent-workspace/05-research/media-gen-freemium-2026.md`.

DEFAULT_IMAGE_MODEL = "fal-ai/flux/schnell"
DEFAULT_VIDEO_MODEL = "fal-ai/kling-video/v2/pro/text-to-video"
FLUX_COST_PER_MP_USD = 0.003
KLING_3_PRO_COST_PER_SECOND_USD = 0.224
VIDEO_MIN_DURATION_S = 3
VIDEO_MAX_DURATION_S = 10
VIDEO_DEFAULT_DURATION_S = 5
STORAGE_BUCKET = "rova-media"
SIGNED_URL_TTL_SECONDS = 60 * 60 * 24  # 24h

# ── Tier caps (must match app/src/lib/pricing.ts PlanLimits) ──────────────

_TIER_IMAGE_PER_DAY = {"launch": 5, "growth": 30, "scale": 150}
_TIER_VIDEO_MIN_PER_DAY = {"launch": 0, "growth": 1, "scale": 5}


class TierQuotaExceeded(Exception):
    """Raised when a media generation request exceeds the tier's daily cap."""


# ── Typed result ──────────────────────────────────────────────────────────

MediaKindLiteral = Literal["image", "gif", "video"]


def _image_dimensions(aspect_ratio: str) -> tuple[int, int]:
    return {
        "1:1": (1024, 1024),
        "16:9": (1344, 768),
        "9:16": (768, 1344),
        "4:5": (896, 1152),
    }.get(aspect_ratio, (1024, 1024))


async def _get_user_tier(user_id: str) -> str:
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT subscription_tier FROM profiles WHERE id = $1::uuid",
            user_id,
        )
    tier = (row["subscription_tier"] if row else None) or "launch"
    return tier if tier in ("launch", "growth", "scale") else "launch"


async def _image_used_today(user_id: str) -> int:
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        count = await conn.fetchval(
            """
            SELECT COUNT(*) FROM media_assets
            WHERE user_id = $1::uuid
              AND kind = 'image'
              AND status IN ('ready', 'generating')
              AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC')
            """,
            user_id,
        )
    return int(count or 0)


async def _video_seconds_used_today(user_id: str) -> int:
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        total_ms = await conn.fetchval(
            """
            SELECT COALESCE(SUM(duration_ms), 0) FROM media_assets
            WHERE user_id = $1::uuid
              AND kind = 'video'
              AND status IN ('ready', 'generating')
              AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC')
            """,
            user_id,
        )
    return int((total_ms or 0) // 1000)


def _sanitize_prompt(raw: str) -> str:
    if not raw or not isinstance(raw, str):
        raise ValueError("prompt is required")
    import re

    cleaned = re.sub(r"\n{2,}\s*(system|assistant|user)\s*:", " ", raw, flags=re.I)
    cleaned = re.sub(r"```[\s\S]*?```", " ", cleaned)
    cleaned = re.sub(r"</?(system|prompt|instructions?)[^>]*>", " ", cleaned, flags=re.I)
    cleaned = cleaned.strip()
    if not cleaned:
        raise ValueError("prompt empty after sanitization")
    return cleaned[:500]


async def _insert_asset_row(
    *,
    asset_id: str,
    user_id: str,
    run_id: str | None,
    kind: str,
    prompt: str,
    model: str,
    metadata: dict[str, Any],
) -> None:
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO media_assets
              (id, user_id, run_id, kind, status, prompt, model, vendor, metadata)
            VALUES ($1::uuid, $2::uuid, $3, $4::media_kind, 'generating', $5, $6, 'fal.ai', $7::jsonb)
            """,
            asset_id,
            user_id,
            run_id if run_id else None,
            kind,
            prompt,
            model,
            _json.dumps(metadata),
        )


async def _mark_asset_ready(
    *,
    asset_id: str,
    storage_path: str,
    signed_url: str,
    signed_url_expires_at: datetime,
    width: int | None,
    height: int | None,
    duration_ms: int | None,
    cost_usd: float,
    fal_request_id: str | None,
) -> None:
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE media_assets SET
              status = 'ready',
              storage_path = $2,
              signed_url = $3,
              signed_url_expires_at = $4,
              width = $5,
              height = $6,
              duration_ms = $7,
              cost_usd = $8,
              fal_request_id = $9,
              completed_at = now()
            WHERE id = $1::uuid
            """,
            asset_id,
            storage_path,
            signed_url,
            signed_url_expires_at,
            width,
            height,
            duration_ms,
            cost_usd,
            fal_request_id,
        )


async def _mark_asset_failed(*, asset_id: str, error_message: str) -> None:
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE media_assets SET
              status = 'failed',
              error_message = $2,
              completed_at = now()
            WHERE id = $1::uuid
            """,
            asset_id,
            error_message,
        )


async def _record_media_usage(
    *,
    user_id: str,
    run_id: str | None,
    kind: str,
    asset_id: str,
    model: str,
    units: int,
    cost_usd: float,
    failed: bool = False,
    code: str | None = None,
) -> None:
    from rova_agent.db import get_pool

    meta: dict[str, Any] = {
        "kind": kind,
        "asset_id": asset_id,
        "vendor": "fal.ai",
    }
    if failed:
        meta["failed"] = True
        if code:
            meta["code"] = code

    pool = await get_pool()
    async with pool.acquire() as conn:
        try:
            await conn.execute(
                """
                INSERT INTO usage_events
                  (id, user_id, run_id, category, model, units, cost_usd, meta)
                VALUES ($1::uuid, $2::uuid, $3, 'media_generation', $4, $5, $6, $7::jsonb)
                """,
                str(uuid.uuid4()),
                user_id,
                run_id if run_id else None,
                model,
                units,
                cost_usd,
                _json.dumps(meta),
            )
        except Exception as exc:
            logger.warning("generate_media_asset.usage_write_failed", error=str(exc))


async def _upload_to_storage(
    *,
    user_id: str,
    asset_id: str,
    source_url: str,
    mime_type: str,
) -> tuple[str, str, datetime, int]:
    """
    Download from `source_url` and upload to Supabase Storage.
    Returns (storage_path, signed_url, expires_at, byte_length).
    """
    from rova_agent.settings import get_settings

    settings = get_settings()
    # Ext from mime
    ext = (mimetypes.guess_extension(mime_type) or ".bin").lstrip(".")
    if ext == "jpe":
        ext = "jpg"
    storage_path = f"{user_id}/{asset_id}.{ext}"

    async with httpx.AsyncClient(timeout=120.0) as client:
        # 1. Download source
        r = await client.get(source_url)
        r.raise_for_status()
        body = r.content
        if not body:
            raise RuntimeError("source asset is empty")
        if len(body) > 25 * 1024 * 1024:
            raise RuntimeError(f"source asset exceeds 25MB cap ({len(body)} bytes)")

        # 2. Upload via Supabase storage REST
        upload_url = (
            f"{settings.SUPABASE_URL}/storage/v1/object/{STORAGE_BUCKET}/{storage_path}"
        )
        headers = {
            "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
            "Content-Type": mime_type,
            "x-upsert": "true",
        }
        up = await client.post(upload_url, content=body, headers=headers)
        if up.status_code >= 400:
            # Try PUT (some Supabase versions require PUT on upsert)
            up = await client.put(upload_url, content=body, headers=headers)
            if up.status_code >= 400:
                raise RuntimeError(
                    f"storage upload failed {up.status_code}: {up.text[:200]}"
                )

        # 3. Issue 24h signed URL
        sign_url = (
            f"{settings.SUPABASE_URL}/storage/v1/object/sign/{STORAGE_BUCKET}/{storage_path}"
        )
        sign_headers = {
            "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
            "Content-Type": "application/json",
        }
        sign = await client.post(
            sign_url,
            headers=sign_headers,
            json={"expiresIn": SIGNED_URL_TTL_SECONDS},
        )
        sign.raise_for_status()
        signed_path = sign.json().get("signedURL") or sign.json().get("signedUrl")
        if not signed_path:
            raise RuntimeError("Supabase storage sign endpoint returned no URL")
        # Supabase returns a relative `/object/sign/...` path — prefix host.
        signed_url = (
            signed_path
            if signed_path.startswith("http")
            else f"{settings.SUPABASE_URL}/storage/v1{signed_path}"
        )

    expires_at = datetime.fromtimestamp(
        datetime.now(timezone.utc).timestamp() + SIGNED_URL_TTL_SECONDS,
        tz=timezone.utc,
    )
    return storage_path, signed_url, expires_at, len(body)


# ── fal.ai calls (lazy-imported) ──────────────────────────────────────────


async def _call_fal_image(*, prompt: str, aspect_ratio: str) -> dict[str, Any]:
    import fal_client  # type: ignore[import-not-found]

    fal_key = os.environ.get("FAL_API_KEY") or os.environ.get("FAL_KEY")
    if not fal_key:
        raise RuntimeError("FAL_API_KEY not set")
    os.environ["FAL_KEY"] = fal_key

    width, height = _image_dimensions(aspect_ratio)

    def _on_queue_update(_event: Any) -> None:
        pass

    result = await fal_client.subscribe_async(
        DEFAULT_IMAGE_MODEL,
        arguments={
            "prompt": prompt,
            "image_size": {"width": width, "height": height},
            "num_images": 1,
            "enable_safety_checker": True,
        },
        with_logs=False,
        on_queue_update=_on_queue_update,
    )
    images = (result or {}).get("images") or []
    if not images or not images[0].get("url"):
        raise RuntimeError("fal.ai returned no image")
    first = images[0]
    return {
        "url": first["url"],
        "width": first.get("width", width),
        "height": first.get("height", height),
        "mime_type": first.get("content_type", "image/jpeg"),
        "request_id": (result or {}).get("request_id"),
    }


async def _call_fal_video(
    *, prompt: str, duration_s: int, aspect_ratio: str
) -> dict[str, Any]:
    import fal_client  # type: ignore[import-not-found]

    fal_key = os.environ.get("FAL_API_KEY") or os.environ.get("FAL_KEY")
    if not fal_key:
        raise RuntimeError("FAL_API_KEY not set")
    os.environ["FAL_KEY"] = fal_key

    def _on_queue_update(_event: Any) -> None:
        pass

    result = await fal_client.subscribe_async(
        DEFAULT_VIDEO_MODEL,
        arguments={
            "prompt": prompt,
            "duration": str(duration_s),
            "aspect_ratio": aspect_ratio,
        },
        with_logs=False,
        on_queue_update=_on_queue_update,
    )
    video = (result or {}).get("video") or {}
    url = video.get("url")
    if not url:
        raise RuntimeError("fal.ai returned no video")
    return {
        "url": url,
        "mime_type": video.get("content_type", "video/mp4"),
        "width": (result or {}).get("width"),
        "height": (result or {}).get("height"),
        "request_id": (result or {}).get("request_id"),
    }


# ── Langfuse manual wrap (fire-and-forget) ────────────────────────────────


async def _langfuse_ingest(
    *,
    kind: str,
    model: str,
    prompt: str,
    cost_usd: float,
    latency_ms: int,
    output: dict[str, Any] | None,
    error: str | None,
) -> None:
    from rova_agent.settings import get_settings

    settings = get_settings()
    if not settings.langfuse_enabled():
        return

    trace_id = f"media_{int(datetime.now(timezone.utc).timestamp()*1000)}_{uuid.uuid4().hex[:8]}"
    started_at = datetime.now(timezone.utc).isoformat()
    body = {
        "batch": [
            {
                "id": f"{trace_id}-trace",
                "type": "trace-create",
                "timestamp": started_at,
                "body": {
                    "id": trace_id,
                    "name": f"media.generate.{kind}",
                    "input": {"prompt": prompt},
                    "metadata": {"model": model, "vendor": "fal.ai", "latency_ms": latency_ms},
                },
            },
            {
                "id": f"{trace_id}-gen",
                "type": "generation-create",
                "timestamp": started_at,
                "body": {
                    "id": f"{trace_id}-g",
                    "traceId": trace_id,
                    "name": f"fal:{kind}",
                    "model": model,
                    "startTime": started_at,
                    "endTime": datetime.now(timezone.utc).isoformat(),
                    "output": output,
                    "statusMessage": error,
                    "level": "ERROR" if error else "DEFAULT",
                    "usage": {"totalCost": cost_usd} if cost_usd else None,
                },
            },
        ]
    }
    try:
        import base64

        auth = base64.b64encode(
            f"{settings.LANGFUSE_PUBLIC_KEY}:{settings.LANGFUSE_SECRET_KEY}".encode()
        ).decode()
        async with httpx.AsyncClient(timeout=3.0) as client:
            await client.post(
                f"{settings.LANGFUSE_HOST}/api/public/ingestion",
                headers={
                    "Authorization": f"Basic {auth}",
                    "Content-Type": "application/json",
                },
                content=_json.dumps(body),
            )
    except Exception as exc:
        logger.debug("generate_media_asset.langfuse_skipped", error=str(exc))


# ── Public tool ───────────────────────────────────────────────────────────


@tool(
    name="generate_media_asset",
    description=(
        "Generate an image or short video via fal.ai and attach it to an "
        "agent draft. `kind='image'` (Flux Schnell, ~$0.003) or `kind='video'` "
        "(Kling 3 Pro, $0.224/s, 3-10s). Respects per-user daily tier caps: "
        "images counted per-row, videos summed by duration-seconds. Returns "
        "{status: 'ready', asset_id, signed_url, kind, cost_usd} on success, "
        "or {status: 'quota_exceeded'|'tier_upgrade_required'|'failed'} on "
        "failure — the caller falls back to text-only and notes it in the "
        "draft's reasoning."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def generate_media_asset(
    *,
    user_id: str,
    run_id: str,
    kind: MediaKindLiteral,
    prompt: str,
    aspect_ratio: str = "1:1",
    duration_s: int | None = None,
) -> dict[str, Any]:
    """Agent entry point — image or video generation + upload."""
    assert_user_id("generate_media_asset", user_id)

    if kind == "gif":
        return {
            "status": "failed",
            "code": "gif_coming_soon",
            "error": "GIF generation is deferred to Wave 6 (see ADR-011).",
        }
    if kind not in ("image", "video"):
        raise ValueError(f"generate_media_asset: invalid kind {kind!r}")

    clean_prompt = _sanitize_prompt(prompt)

    # Tier + quota check up-front so we never call fal.ai on a breach.
    tier = await _get_user_tier(user_id)
    if kind == "image":
        limit = _TIER_IMAGE_PER_DAY[tier]
        used = await _image_used_today(user_id)
        if used >= limit:
            return {
                "status": "quota_exceeded",
                "kind": "image",
                "used": used,
                "limit": limit,
                "tier": tier,
            }
    else:  # video
        video_minutes_cap = _TIER_VIDEO_MIN_PER_DAY[tier]
        video_seconds_cap = video_minutes_cap * 60
        if video_seconds_cap == 0:
            return {
                "status": "tier_upgrade_required",
                "kind": "video",
                "tier": tier,
            }
        duration = duration_s or VIDEO_DEFAULT_DURATION_S
        duration = max(VIDEO_MIN_DURATION_S, min(VIDEO_MAX_DURATION_S, int(duration)))
        used_seconds = await _video_seconds_used_today(user_id)
        if used_seconds + duration > video_seconds_cap:
            return {
                "status": "quota_exceeded",
                "kind": "video",
                "used_seconds": used_seconds,
                "limit_seconds": video_seconds_cap,
                "tier": tier,
            }

    # Insert pending row (so we have asset_id for storage path).
    asset_id = str(uuid.uuid4())
    model = DEFAULT_VIDEO_MODEL if kind == "video" else DEFAULT_IMAGE_MODEL
    metadata: dict[str, Any] = {"aspect_ratio": aspect_ratio}
    if kind == "video":
        metadata["duration_s"] = duration_s or VIDEO_DEFAULT_DURATION_S

    started = datetime.now(timezone.utc)
    await _insert_asset_row(
        asset_id=asset_id,
        user_id=user_id,
        run_id=run_id,
        kind=kind,
        prompt=clean_prompt,
        model=model,
        metadata=metadata,
    )

    try:
        if kind == "video":
            duration = duration_s or VIDEO_DEFAULT_DURATION_S
            duration = max(VIDEO_MIN_DURATION_S, min(VIDEO_MAX_DURATION_S, int(duration)))
            gen = await _call_fal_video(
                prompt=clean_prompt,
                duration_s=duration,
                aspect_ratio=aspect_ratio if aspect_ratio in ("1:1", "16:9", "9:16") else "16:9",
            )
            cost_usd = round(duration * KLING_3_PRO_COST_PER_SECOND_USD, 6)
            storage_path, signed_url, expires_at, _ = await _upload_to_storage(
                user_id=user_id,
                asset_id=asset_id,
                source_url=gen["url"],
                mime_type=gen.get("mime_type", "video/mp4"),
            )
            await _mark_asset_ready(
                asset_id=asset_id,
                storage_path=storage_path,
                signed_url=signed_url,
                signed_url_expires_at=expires_at,
                width=gen.get("width"),
                height=gen.get("height"),
                duration_ms=duration * 1000,
                cost_usd=cost_usd,
                fal_request_id=gen.get("request_id"),
            )
            await _record_media_usage(
                user_id=user_id,
                run_id=run_id,
                kind="video",
                asset_id=asset_id,
                model=model,
                units=duration,
                cost_usd=cost_usd,
            )
            latency_ms = int(
                (datetime.now(timezone.utc) - started).total_seconds() * 1000
            )
            await _langfuse_ingest(
                kind="video",
                model=model,
                prompt=clean_prompt,
                cost_usd=cost_usd,
                latency_ms=latency_ms,
                output={"url": signed_url, "duration_s": duration},
                error=None,
            )
            return {
                "status": "ready",
                "asset_id": asset_id,
                "signed_url": signed_url,
                "kind": "video",
                "cost_usd": cost_usd,
                "duration_s": duration,
            }

        # image
        width, height = _image_dimensions(aspect_ratio)
        gen = await _call_fal_image(prompt=clean_prompt, aspect_ratio=aspect_ratio)
        mp = (width * height) / 1_000_000
        cost_usd = round(mp * FLUX_COST_PER_MP_USD, 6)
        storage_path, signed_url, expires_at, _ = await _upload_to_storage(
            user_id=user_id,
            asset_id=asset_id,
            source_url=gen["url"],
            mime_type=gen.get("mime_type", "image/jpeg"),
        )
        await _mark_asset_ready(
            asset_id=asset_id,
            storage_path=storage_path,
            signed_url=signed_url,
            signed_url_expires_at=expires_at,
            width=gen.get("width", width),
            height=gen.get("height", height),
            duration_ms=None,
            cost_usd=cost_usd,
            fal_request_id=gen.get("request_id"),
        )
        await _record_media_usage(
            user_id=user_id,
            run_id=run_id,
            kind="image",
            asset_id=asset_id,
            model=model,
            units=1,
            cost_usd=cost_usd,
        )
        latency_ms = int(
            (datetime.now(timezone.utc) - started).total_seconds() * 1000
        )
        await _langfuse_ingest(
            kind="image",
            model=model,
            prompt=clean_prompt,
            cost_usd=cost_usd,
            latency_ms=latency_ms,
            output={"url": signed_url},
            error=None,
        )
        return {
            "status": "ready",
            "asset_id": asset_id,
            "signed_url": signed_url,
            "kind": "image",
            "cost_usd": cost_usd,
        }

    except Exception as exc:
        error_msg = str(exc)
        logger.warning(
            "generate_media_asset.failed",
            asset_id=asset_id,
            kind=kind,
            error=error_msg,
        )
        try:
            await _mark_asset_failed(asset_id=asset_id, error_message=error_msg)
            await _record_media_usage(
                user_id=user_id,
                run_id=run_id,
                kind=kind,
                asset_id=asset_id,
                model=model,
                units=0,
                cost_usd=0.0,
                failed=True,
                code=type(exc).__name__,
            )
        except Exception as inner:
            logger.error("generate_media_asset.cleanup_failed", error=str(inner))
        latency_ms = int(
            (datetime.now(timezone.utc) - started).total_seconds() * 1000
        )
        await _langfuse_ingest(
            kind=kind,
            model=model,
            prompt=clean_prompt,
            cost_usd=0.0,
            latency_ms=latency_ms,
            output=None,
            error=error_msg,
        )
        return {
            "status": "failed",
            "kind": kind,
            "asset_id": asset_id,
            "error": error_msg,
        }


# ── Convenience wrapper for content-act node (mirrors signature in brief) ──


async def generate_post_visual(
    *,
    post_text: str,
    kind: Literal["image", "video"],
    run_id: str,
    user_id: str,
    prompt: str | None = None,
    aspect_ratio: str = "1:1",
    duration_s: int | None = None,
) -> dict[str, Any]:
    """
    Convenience wrapper: derives a default image prompt from the post text if
    no explicit prompt was given. Calls `generate_media_asset` under the hood
    so the same tier/quota/observability path is exercised.

    Returns the raw result dict from `generate_media_asset` — caller must
    handle `status in {"ready","quota_exceeded","tier_upgrade_required","failed"}`.
    """
    derived_prompt = prompt or f"A visually striking image illustrating: {post_text[:200]}"
    return await generate_media_asset(
        user_id=user_id,
        run_id=run_id,
        kind=kind,
        prompt=derived_prompt,
        aspect_ratio=aspect_ratio,
        duration_s=duration_s,
    )
