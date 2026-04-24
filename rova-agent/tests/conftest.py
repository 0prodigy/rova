"""
Shared test fixtures for rova-agent tests.

Environment variables are set here with test values so that
settings.py boots without real credentials.
"""

from __future__ import annotations

import os
import pytest

# ── Minimal env vars required by Settings before any import ──────────────

TEST_ENV = {
    "SUPABASE_DB_URL": "postgresql://postgres:test@localhost:5432/rova_test",
    "SUPABASE_URL": "https://test.supabase.co",
    "SUPABASE_SERVICE_ROLE_KEY": "test-service-role-key",
    "LANGFUSE_PUBLIC_KEY": "pk-lf-test-public",
    "LANGFUSE_SECRET_KEY": "sk-lf-test-secret",
    "LANGFUSE_HOST": "https://cloud.langfuse.com",
    "OTEL_EXPORTER_OTLP_ENDPOINT": "http://localhost:4318",
    "OTEL_EXPORTER_OTLP_HEADERS": "Authorization=Basic dGVzdDp0ZXN0",
    "INNGEST_SIGNING_KEY": "test-inngest-signing-key",
    "INNGEST_EVENT_KEY": "test-inngest-event-key",
    "GEMINI_API_KEY": "test-gemini-api-key",
    "ROVA_AGENT_SERVICE_TOKEN": "test-service-token-32-bytes-padded!!",
    "ENV": "test",
    "LOG_LEVEL": "WARNING",  # quieter test output
}


def pytest_configure(config):
    """Set env vars before any module-level Settings() instantiation."""
    for k, v in TEST_ENV.items():
        os.environ.setdefault(k, v)


@pytest.fixture(autouse=True)
def patch_env(monkeypatch):
    """Ensure all test env vars are set for every test."""
    for k, v in TEST_ENV.items():
        monkeypatch.setenv(k, v)
    # Clear lru_cache so settings picks up patched env
    from rova_agent.settings import get_settings
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()
