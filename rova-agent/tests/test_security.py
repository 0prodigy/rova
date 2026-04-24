"""
HMAC security middleware tests.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import time
import pytest


TOKEN = "test-service-token-32-bytes-padded!!"


def _sign(body: bytes, token: str = TOKEN, skew: int = 0) -> dict:
    ts = str(int(time.time()) + skew)
    message = f"{ts}.".encode() + body
    sig = hmac.new(token.encode(), message, hashlib.sha256).hexdigest()
    return {"X-Rova-Signature": f"sha256={sig}", "X-Rova-Timestamp": ts}


def test_sign_request_helper():
    """sign_request() produces verifiable headers."""
    from rova_agent.security import sign_request

    body = b'{"test": true}'
    ts, sig_header = sign_request(body, token=TOKEN)

    assert sig_header.startswith("sha256=")
    sig_hex = sig_header[len("sha256="):]

    message = f"{ts}.".encode() + body
    expected = hmac.new(TOKEN.encode(), message, hashlib.sha256).hexdigest()
    assert hmac.compare_digest(expected, sig_hex)


def test_pii_scrub_email():
    """PII scrubber replaces emails in strings."""
    from rova_agent.observability.pii import scrub_value

    result = scrub_value("Contact user@example.com for details")
    assert "user@example.com" not in result
    assert "[email]" in result


def test_pii_scrub_sensitive_keys():
    """PII scrubber redacts known sensitive dict keys."""
    from rova_agent.observability.pii import scrub_dict

    data = {"api_key": "super-secret-123", "username": "alice", "access_token": "tok_abc"}
    result = scrub_dict(data)

    assert result["api_key"] == "[redacted]"
    assert result["access_token"] == "[redacted]"
    assert result["username"] == "alice"  # not sensitive


def test_pii_scrub_nested():
    """PII scrubber handles nested dicts."""
    from rova_agent.observability.pii import scrub_dict

    data = {"outer": {"inner": {"password": "s3cr3t", "name": "bob"}}}
    result = scrub_dict(data)

    assert result["outer"]["inner"]["password"] == "[redacted]"
    assert result["outer"]["inner"]["name"] == "bob"


def test_settings_fast_fail_missing_var(monkeypatch):
    """Settings raises ValidationError if a required var is missing."""
    from pydantic import ValidationError

    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    from rova_agent.settings import get_settings
    get_settings.cache_clear()

    with pytest.raises((ValidationError, Exception)):
        get_settings()

    # Restore
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-api-key")
    get_settings.cache_clear()


def test_settings_rejects_pooler_url(monkeypatch):
    """Settings rejects pgbouncer/pooler URLs."""
    from pydantic import ValidationError

    monkeypatch.setenv(
        "SUPABASE_DB_URL",
        "postgresql://postgres:test@aws-0-us-east-1.pooler.supabase.com:6543/postgres",
    )
    from rova_agent.settings import get_settings
    get_settings.cache_clear()

    with pytest.raises((ValidationError, Exception)):
        get_settings()

    # Restore
    monkeypatch.setenv("SUPABASE_DB_URL", "postgresql://postgres:test@localhost:5432/rova_test")
    get_settings.cache_clear()
