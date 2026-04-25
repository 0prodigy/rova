"""Sanity import + route registration test for cards & skills routers (no DB)."""
from __future__ import annotations

from rova_agent.routes.cards import router as cards_router
from rova_agent.routes.skills import router as skills_router


def test_cards_router_paths():
    paths = {r.path for r in cards_router.routes}
    assert "/api/goals/{run_id}/cards" in paths
    assert "/api/goals/{run_id}/cards/{card_id}/confirm" in paths


def test_skills_router_paths():
    paths = {r.path for r in skills_router.routes}
    assert "/api/skills" in paths


def test_cards_router_methods():
    routes = {(r.path, frozenset(r.methods)) for r in cards_router.routes
              if hasattr(r, "methods")}
    assert any(p == "/api/goals/{run_id}/cards" and "GET" in m for p, m in routes)
    assert any("confirm" in p and "POST" in m for p, m in routes)
