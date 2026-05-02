"""
Shared test fixtures for rova-agent tests.
T-P0: Updated for LangGraph + LiteLLM architecture.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest

# ── Path bootstrap ────────────────────────────────────────────────────────
# `system/` (engine façade) and `products/` (product directories) live at
# repo root, but rova-agent's pytest cwd is `rova-agent/` — its own package
# is installed via editable install but the repo-root packages are not.
# Insert repo root so tests can `from system.X import ...` / `from
# products.X import ...` without each test fighting sys.path.
_REPO_ROOT = Path(__file__).resolve().parent.parent.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

# ── Minimal env vars required by Settings before any import ──────────────

TEST_ENV = {
    "SUPABASE_DATABASE_URL": "postgresql://postgres:test@localhost:5432/rova_test",
    "SUPABASE_URL": "http://localhost:54321",
    "SUPABASE_SERVICE_ROLE_KEY": "test-service-role-key",
    "LITELLM_BASE_URL": "http://localhost:4000",
    "LITELLM_MASTER_KEY": "sk-test-master",
    "LANGFUSE_PUBLIC_KEY": "pk-lf-test-public",
    "LANGFUSE_SECRET_KEY": "sk-lf-test-secret",
    "LANGFUSE_HOST": "http://localhost:3002",
    "OTEL_EXPORTER_OTLP_ENDPOINT": "http://localhost:4318",
    "INNGEST_SIGNING_KEY": "0" * 64,  # 64-hex placeholder; passes settings validator
    "INNGEST_EVENT_KEY": "test-inngest-event-key",
    "ENV": "test",
    "LOG_LEVEL": "WARNING",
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
    from rova_agent.settings import get_settings
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()
