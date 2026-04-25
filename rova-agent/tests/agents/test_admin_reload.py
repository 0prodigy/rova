"""Wave D4 admin reload route — auth + reload semantics."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from fastapi import FastAPI

from rova_agent.routes.admin import router as admin_router


@pytest.fixture
def client():
    app = FastAPI()
    app.include_router(admin_router)
    return TestClient(app)


def test_reload_requires_bearer(client):
    r = client.post("/admin/tools/reload")
    assert r.status_code == 401


def test_reload_rejects_wrong_bearer(client):
    r = client.post("/admin/tools/reload", headers={"Authorization": "Bearer wrong"})
    assert r.status_code == 401


def test_reload_accepts_service_role(client, monkeypatch):
    # conftest sets SUPABASE_SERVICE_ROLE_KEY=test-service-role-key
    r = client.post("/admin/tools/reload",
                    headers={"Authorization": "Bearer test-service-role-key"})
    assert r.status_code == 200
    body = r.json()
    assert "added" in body and "removed" in body and "total" in body
    assert isinstance(body["total"], int)
    assert body["total"] > 0
