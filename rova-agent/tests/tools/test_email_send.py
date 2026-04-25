"""
tests/tools/test_email_send.py — T-CODER-06 email_send tool tests.

Covers:
  1. Bad `to` email rejected by validator.
  2. Subject > 200 chars rejected.
  3. body_text > 50000 chars rejected.
  4. Dry-run default writes JSON file + returns provider="dry_run", ok=True.
  5. Resend success path (httpx.AsyncClient.post monkeypatched).
  6. SMTP path (aiosmtplib.send monkeypatched).

Tests run in `local` env with EMAIL_SAFE_MODE=True by default; the dry-run
short-circuit is disabled for paths 5 & 6 by toggling settings.
"""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from pydantic import ValidationError

from rova_agent.tools.registry.email_send import EmailSendArgs, Tool as EmailSendTool


# ── 1-3. Pydantic validation ────────────────────────────────────────────────


def test_invalid_email_rejected():
    with pytest.raises(ValidationError):
        EmailSendArgs(
            to="not-an-email",
            subject="hi",
            body_text="hello",
        )


def test_subject_too_long_rejected():
    with pytest.raises(ValidationError):
        EmailSendArgs(
            to="user@example.com",
            subject="x" * 201,
            body_text="hello",
        )


def test_body_too_long_rejected():
    with pytest.raises(ValidationError):
        EmailSendArgs(
            to="user@example.com",
            subject="hi",
            body_text="x" * 50_001,
        )


# ── 4. Dry-run path ─────────────────────────────────────────────────────────


@pytest.fixture
def dry_run_settings(monkeypatch, tmp_path: Path):
    """Force EMAIL_SAFE_MODE on and ENV=local; redirect EMAIL_SENT_DIR to tmp_path."""
    from rova_agent.settings import get_settings

    get_settings.cache_clear()
    monkeypatch.setenv("ENV", "local")
    monkeypatch.setenv("EMAIL_SAFE_MODE", "true")
    monkeypatch.setenv("EMAIL_SENT_DIR", str(tmp_path))
    # Ensure no provider keys leak in from .env
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    monkeypatch.delenv("SMTP_HOST", raising=False)
    yield tmp_path
    get_settings.cache_clear()


async def test_dry_run_writes_file_and_returns_ok(dry_run_settings: Path):
    tool = EmailSendTool()
    result = await tool.ainvoke(
        {
            "to": "user@example.com",
            "subject": "Hello",
            "body_text": "Hi there!",
        }
    )

    assert result["ok"] is True
    assert result["provider"] == "dry_run"
    assert result["message_id"].startswith("rova-")

    # The JSON record must be present in the tmp dir.
    files = list(dry_run_settings.glob("*.json"))
    assert len(files) == 1
    payload = json.loads(files[0].read_text())
    assert payload["to"] == "user@example.com"
    assert payload["subject"] == "Hello"
    assert payload["body_text"] == "Hi there!"
    assert payload["message_id"] == result["message_id"]


# ── 5. Resend success path ──────────────────────────────────────────────────


@pytest.fixture
def resend_settings(monkeypatch):
    """Disable safe mode + set RESEND_API_KEY so Resend branch is taken."""
    from rova_agent.settings import get_settings

    get_settings.cache_clear()
    monkeypatch.setenv("ENV", "local")
    monkeypatch.setenv("EMAIL_SAFE_MODE", "false")
    monkeypatch.setenv("RESEND_API_KEY", "re_test_key")
    monkeypatch.setenv("SMTP_FROM", "noreply@rova.example.com")
    monkeypatch.delenv("SMTP_HOST", raising=False)
    yield
    get_settings.cache_clear()


async def test_resend_success_path(resend_settings, monkeypatch):
    import httpx

    class _Resp:
        status_code = 200
        text = '{"id":"re_abc123"}'

        def json(self):
            return {"id": "re_abc123"}

    async def _fake_post(self, url, *args, **kwargs):
        # Sanity-check: we hit the Resend endpoint with auth + JSON payload
        assert url == "https://api.resend.com/emails"
        assert kwargs["headers"]["Authorization"] == "Bearer re_test_key"
        assert kwargs["json"]["to"] == ["user@example.com"]
        assert kwargs["json"]["subject"] == "Hello"
        return _Resp()

    monkeypatch.setattr(httpx.AsyncClient, "post", _fake_post)

    tool = EmailSendTool()
    result = await tool.ainvoke(
        {
            "to": "user@example.com",
            "subject": "Hello",
            "body_text": "Hi",
            "body_html": "<p>Hi</p>",
            "reply_to": "noreply@rova.example.com",
        }
    )

    assert result["ok"] is True
    assert result["provider"] == "resend"
    assert result["message_id"] == "re_abc123"


# ── 6. SMTP path ────────────────────────────────────────────────────────────


@pytest.fixture
def smtp_settings(monkeypatch):
    """Disable safe mode + set SMTP_HOST so SMTP branch is taken."""
    from rova_agent.settings import get_settings

    get_settings.cache_clear()
    monkeypatch.setenv("ENV", "local")
    monkeypatch.setenv("EMAIL_SAFE_MODE", "false")
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")
    monkeypatch.setenv("SMTP_PORT", "587")
    monkeypatch.setenv("SMTP_USER", "user")
    monkeypatch.setenv("SMTP_PASSWORD", "secret")
    monkeypatch.setenv("SMTP_FROM", "noreply@rova.example.com")
    yield
    get_settings.cache_clear()


async def test_smtp_path(smtp_settings, monkeypatch):
    import aiosmtplib

    fake_send = AsyncMock(return_value=({}, "OK"))
    monkeypatch.setattr(aiosmtplib, "send", fake_send)

    tool = EmailSendTool()
    result = await tool.ainvoke(
        {
            "to": "user@example.com",
            "subject": "Hello",
            "body_text": "Hi",
        }
    )

    assert result["ok"] is True
    assert result["provider"] == "smtp"
    assert result["message_id"].startswith("rova-")
    fake_send.assert_awaited_once()
    # Inspect kwargs: hostname, start_tls, auth credentials
    _, kwargs = fake_send.call_args
    assert kwargs["hostname"] == "smtp.example.com"
    assert kwargs["port"] == 587
    assert kwargs["start_tls"] is True
    assert kwargs["username"] == "user"
    assert kwargs["password"] == "secret"
