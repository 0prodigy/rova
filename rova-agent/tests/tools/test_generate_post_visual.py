"""
Unit tests for the generate_post_visual / generate_media_asset tool (T-W5-03b).

These tests exercise the Python agent tool WITHOUT hitting fal.ai, Supabase
Storage, or the database — every external dependency is mocked via
monkeypatch. This keeps CI at $0 vendor spend and <100ms per test.

What's covered:
  1. Module is importable (proves brief §8 exit gate).
  2. generate_media_asset with `kind='video'` on Launch tier returns
     {status: 'tier_upgrade_required'} WITHOUT calling fal.ai.
  3. generate_media_asset with `kind='image'` at quota cap returns
     {status: 'quota_exceeded'} WITHOUT calling fal.ai.
  4. generate_media_asset happy path (kind='image', under cap) returns
     {status: 'ready'} with the expected asset_id + signed_url.
  5. generate_post_visual is a thin wrapper that derives a prompt and
     delegates to generate_media_asset.
"""

from __future__ import annotations

import sys
import uuid
from typing import Any

import pytest


# ── Module import test (always runs, no monkeypatching needed) ───────────


def test_module_imports_cleanly() -> None:
    """Brief §8: `.venv/bin/python3 -c "from rova_agent.tools.media import ..."` must pass."""
    from rova_agent.tools.media import (  # noqa: F401
        generate_media_asset,
        generate_post_visual,
        TierQuotaExceeded,
    )


# ── Shared helpers: patch all DB + fal + storage surfaces ────────────────


def _install_db_stubs(
    monkeypatch: pytest.MonkeyPatch,
    *,
    tier: str = "launch",
    image_used: int = 0,
    video_seconds_used: int = 0,
) -> dict[str, list[Any]]:
    """
    Replaces the DB helpers in rova_agent.tools.media with async stubs.

    Returns a dict of recorded calls per helper so assertions can verify
    what was written. Silent success for writes.
    """
    import rova_agent.tools.media as media_mod

    recorded: dict[str, list[Any]] = {
        "insert_asset": [],
        "mark_ready": [],
        "mark_failed": [],
        "record_usage": [],
    }

    async def fake_tier(user_id: str) -> str:
        return tier

    async def fake_image_used(user_id: str) -> int:
        return image_used

    async def fake_video_used(user_id: str) -> int:
        return video_seconds_used

    async def fake_insert_asset(**kwargs: Any) -> None:
        recorded["insert_asset"].append(kwargs)

    async def fake_mark_ready(**kwargs: Any) -> None:
        recorded["mark_ready"].append(kwargs)

    async def fake_mark_failed(**kwargs: Any) -> None:
        recorded["mark_failed"].append(kwargs)

    async def fake_record_usage(**kwargs: Any) -> None:
        recorded["record_usage"].append(kwargs)

    async def fake_langfuse(**_kwargs: Any) -> None:
        return None

    monkeypatch.setattr(media_mod, "_get_user_tier", fake_tier)
    monkeypatch.setattr(media_mod, "_image_used_today", fake_image_used)
    monkeypatch.setattr(media_mod, "_video_seconds_used_today", fake_video_used)
    monkeypatch.setattr(media_mod, "_insert_asset_row", fake_insert_asset)
    monkeypatch.setattr(media_mod, "_mark_asset_ready", fake_mark_ready)
    monkeypatch.setattr(media_mod, "_mark_asset_failed", fake_mark_failed)
    monkeypatch.setattr(media_mod, "_record_media_usage", fake_record_usage)
    monkeypatch.setattr(media_mod, "_langfuse_ingest", fake_langfuse)
    # user_id guard is a no-op in tests (no session context set)
    return recorded


def _install_fal_stubs(
    monkeypatch: pytest.MonkeyPatch,
    *,
    image_url: str = "https://fal.example/out.jpg",
    video_url: str = "https://fal.example/out.mp4",
    raise_on_image: bool = False,
    raise_on_video: bool = False,
) -> dict[str, int]:
    """Replace the internal fal.ai callers so nothing hits the network."""
    import rova_agent.tools.media as media_mod

    counters = {"image_calls": 0, "video_calls": 0}

    async def fake_image(**_kwargs: Any) -> dict[str, Any]:
        counters["image_calls"] += 1
        if raise_on_image:
            raise RuntimeError("fal.ai image failed")
        return {
            "url": image_url,
            "width": 1024,
            "height": 1024,
            "mime_type": "image/jpeg",
            "request_id": "req-img-1",
        }

    async def fake_video(**_kwargs: Any) -> dict[str, Any]:
        counters["video_calls"] += 1
        if raise_on_video:
            raise RuntimeError("fal.ai video failed")
        return {
            "url": video_url,
            "mime_type": "video/mp4",
            "width": 1080,
            "height": 1920,
            "request_id": "req-vid-1",
        }

    async def fake_upload(**kwargs: Any) -> tuple[str, str, Any, int]:
        from datetime import datetime, timezone, timedelta

        asset_id = kwargs["asset_id"]
        user_id = kwargs["user_id"]
        mime = kwargs.get("mime_type", "application/octet-stream")
        ext = {"image/jpeg": "jpg", "video/mp4": "mp4"}.get(mime, "bin")
        storage_path = f"{user_id}/{asset_id}.{ext}"
        signed_url = f"https://supabase.example/storage/{storage_path}?sig=TEST"
        expires = datetime.now(timezone.utc) + timedelta(hours=24)
        return storage_path, signed_url, expires, 12345

    monkeypatch.setattr(media_mod, "_call_fal_image", fake_image)
    monkeypatch.setattr(media_mod, "_call_fal_video", fake_video)
    monkeypatch.setattr(media_mod, "_upload_to_storage", fake_upload)
    return counters


# ── Actual tests ─────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_video_on_launch_tier_returns_tier_upgrade_required(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Launch tier has videoMinutesPerDay=0 — the tool must short-circuit
    before any fal.ai call."""
    _install_db_stubs(monkeypatch, tier="launch")
    counters = _install_fal_stubs(monkeypatch)

    from rova_agent.tools.media import generate_media_asset

    result = await generate_media_asset(
        user_id=str(uuid.uuid4()),
        run_id=str(uuid.uuid4()),
        kind="video",
        prompt="A cinematic sunset over a mountain range.",
        aspect_ratio="16:9",
        duration_s=5,
    )

    assert result["status"] == "tier_upgrade_required"
    assert result["kind"] == "video"
    assert result["tier"] == "launch"
    # Critically: fal.ai must NOT have been called.
    assert counters["video_calls"] == 0


@pytest.mark.asyncio
async def test_image_at_quota_returns_quota_exceeded(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Growth caps images at 30/day. If used=30, the tool short-circuits."""
    _install_db_stubs(monkeypatch, tier="growth", image_used=30)
    counters = _install_fal_stubs(monkeypatch)

    from rova_agent.tools.media import generate_media_asset

    result = await generate_media_asset(
        user_id=str(uuid.uuid4()),
        run_id=str(uuid.uuid4()),
        kind="image",
        prompt="A sunset.",
    )

    assert result["status"] == "quota_exceeded"
    assert result["kind"] == "image"
    assert result["used"] == 30
    assert result["limit"] == 30
    assert counters["image_calls"] == 0


@pytest.mark.asyncio
async def test_image_happy_path_on_growth_tier(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Under the cap on Growth → fal.ai called, asset inserted, usage logged."""
    recorded = _install_db_stubs(monkeypatch, tier="growth", image_used=2)
    counters = _install_fal_stubs(monkeypatch)

    from rova_agent.tools.media import generate_media_asset

    result = await generate_media_asset(
        user_id=str(uuid.uuid4()),
        run_id=str(uuid.uuid4()),
        kind="image",
        prompt="A sunset over mountains.",
        aspect_ratio="1:1",
    )

    assert result["status"] == "ready", result
    assert result["kind"] == "image"
    assert result["asset_id"]
    assert result["signed_url"].startswith("https://supabase.example/")
    assert result["cost_usd"] > 0

    # Side-effects landed.
    assert counters["image_calls"] == 1
    assert len(recorded["insert_asset"]) == 1
    assert len(recorded["mark_ready"]) == 1
    assert len(recorded["record_usage"]) == 1
    # usage_events logged a successful row (units=1, cost>0)
    usage = recorded["record_usage"][0]
    assert usage["kind"] == "image"
    assert usage["units"] == 1
    assert usage["cost_usd"] > 0
    assert not usage.get("failed", False)


@pytest.mark.asyncio
async def test_generate_post_visual_wraps_generate_media_asset(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The convenience wrapper must derive a prompt and delegate."""
    _install_db_stubs(monkeypatch, tier="growth", image_used=0)
    counters = _install_fal_stubs(monkeypatch)

    from rova_agent.tools.media import generate_post_visual

    result = await generate_post_visual(
        post_text="Here's what I learned shipping a durable agent loop.",
        kind="image",
        run_id=str(uuid.uuid4()),
        user_id=str(uuid.uuid4()),
    )

    assert result["status"] == "ready"
    assert counters["image_calls"] == 1


@pytest.mark.asyncio
async def test_failed_fal_call_writes_failure_row_and_zero_cost_usage(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Usage events must be written even on failure, per brief + PRINCIPLES §3."""
    recorded = _install_db_stubs(monkeypatch, tier="growth", image_used=0)
    _install_fal_stubs(monkeypatch, raise_on_image=True)

    from rova_agent.tools.media import generate_media_asset

    result = await generate_media_asset(
        user_id=str(uuid.uuid4()),
        run_id=str(uuid.uuid4()),
        kind="image",
        prompt="anything",
    )

    assert result["status"] == "failed"
    assert result["kind"] == "image"
    assert len(recorded["mark_failed"]) == 1
    # usage_events recorded the attempt at cost 0.
    assert len(recorded["record_usage"]) == 1
    usage = recorded["record_usage"][0]
    assert usage["failed"] is True
    assert usage["cost_usd"] == 0.0
