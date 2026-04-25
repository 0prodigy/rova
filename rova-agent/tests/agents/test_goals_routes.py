"""Wave E1 goals API — intake classification + route registration."""
from __future__ import annotations

from rova_agent.routes.goals import (
    _classify, _prereq_for, _accelerators_for,
    router as goals_router,
)


def test_intake_classifier_career():
    assert _classify("Get me 10 qualified job leads", None) == "career"
    assert _classify("Help me find a senior SDE role", None) == "career"


def test_intake_classifier_social():
    assert _classify("Grow my LinkedIn audience to 10k", None) == "social"
    assert _classify("Schedule weekly Instagram posts", None) == "social"


def test_intake_classifier_personal():
    assert _classify("Plan a 2-week trip to Tokyo under $3000", None) == "personal"
    assert _classify("Build a 14-day itinerary for Paris", None) == "personal"


def test_intake_classifier_respects_hint():
    assert _classify("Get me a job", "social") == "social"
    assert _classify("Random prompt", "other") == "other"


def test_prereq_for_career_required_keys():
    spec = _prereq_for("career")
    assert {"resume", "target_roles", "geography"}.issubset(set(spec["required"]))


def test_prereq_for_social_required_keys():
    spec = _prereq_for("social")
    assert {"platform", "niche", "weekly_cadence"}.issubset(set(spec["required"]))


def test_prereq_for_personal_required_keys():
    spec = _prereq_for("personal")
    assert {"budget", "dates", "destination"}.issubset(set(spec["required"]))


def test_accelerators_career():
    accs = _accelerators_for("career")
    assert any(a["id"] == "linkedin_oauth" and a["blocking"] is False for a in accs)


def test_goals_router_paths():
    paths = {r.path for r in goals_router.routes}
    assert "/api/goals/intake" in paths
    assert "/api/goals/start" in paths
    assert "/api/goals/{run_id}" in paths
    assert "/api/goals/{run_id}/plan" in paths
    assert "/api/goals/{run_id}/steps" in paths


def test_intake_endpoint_returns_career_spec():
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    app = FastAPI()
    app.include_router(goals_router)
    client = TestClient(app)
    r = client.post("/api/goals/intake", json={
        "goal_prompt": "Get me 10 qualified job leads as copy-paste cards",
    })
    assert r.status_code == 200
    body = r.json()
    assert body["goal_kind"] == "career"
    assert "resume" in body["prereq_spec"]["required"]
    assert any(a["id"] == "linkedin_oauth" for a in body["accelerators"])
