"""T-CODER-03 profile_match tests — deterministic, no real embeddings."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from rova_agent.tools.registry.profile_match import (
    Tool as ProfileMatchTool,
    _canon,
    _hard_match,
    _location_fit,
    _normalize_weights,
    _parse_resume_level,
    _seniority_fit,
    _skill_score,
)


CASES_PATH = (
    Path(__file__).resolve().parent.parent
    / "fixtures" / "profile_match" / "cases.json"
)


@pytest.mark.asyncio
@pytest.mark.parametrize("case", json.loads(CASES_PATH.read_text()))
async def test_fixture_case_within_band(case, monkeypatch):
    # Force the embedding fallback path so tests are deterministic + offline.
    async def fail_embed(_):  # pragma: no cover - exercised via fallback
        raise RuntimeError("OPENAI_API_KEY not set in tests")

    import rova_agent.tools.registry.profile_match as pm_mod
    monkeypatch.setattr(pm_mod, "_soft_match",
                         lambda missing, rs, **kw: _empty_soft())

    tool = ProfileMatchTool()
    out = await tool._arun(resume=case["resume"], jd=case["jd"])
    lo, hi = case["expected_score_band"]
    assert lo <= out["score"] <= hi, (
        f"{case['case']}: score {out['score']} outside [{lo},{hi}]; rationale={out['rationale']}"
    )
    assert out["seniority_fit"] == case["expected_seniority_fit"]
    assert out["location_fit"] == case["expected_location_fit"]
    assert "schema_version" in out


async def _empty_soft():
    return [], set()


def test_canon_alias_mapping():
    assert _canon("Node.js") == "node"
    assert _canon("PostgreSQL") == "postgres"
    assert _canon("k8s") == "kubernetes"
    assert _canon("Go") == "golang"
    assert _canon("typescript") == "typescript"


def test_hard_match_partitions_correctly():
    rs = {"python", "postgres"}
    req = {"python", "kafka"}
    pref = {"postgres", "redis"}
    matched_req, matched_pref, missing = _hard_match(rs, req, pref)
    assert matched_req == {"python"}
    assert matched_pref == {"postgres"}
    assert missing == {"kafka"}


def test_skill_score_full_match():
    score = _skill_score(
        matched_req={"a", "b"}, matched_pref={"c"},
        soft_matched_req=set(),
        jd_required={"a", "b"}, jd_preferred={"c"},
    )
    assert score == pytest.approx(100.0)


def test_skill_score_half_required():
    score = _skill_score(
        matched_req={"a"}, matched_pref=set(),
        soft_matched_req=set(),
        jd_required={"a", "b"}, jd_preferred=set(),
    )
    assert 40 <= score <= 60  # exactly 50


def test_skill_score_soft_credit():
    score_hard = _skill_score(
        matched_req={"a"}, matched_pref=set(),
        soft_matched_req=set(),
        jd_required={"a", "b"}, jd_preferred=set(),
    )
    score_soft = _skill_score(
        matched_req={"a"}, matched_pref=set(),
        soft_matched_req={"b"},
        jd_required={"a", "b"}, jd_preferred=set(),
    )
    # soft match contributes 0.6 weight vs 0 → score should rise
    assert score_soft > score_hard


def test_parse_resume_level_senior():
    r = {"work": [{"title": "Senior Backend Engineer"}]}
    assert _parse_resume_level(r) == "senior"


def test_parse_resume_level_staff():
    r = {"work": [{"title": "Staff Software Engineer"}]}
    assert _parse_resume_level(r) == "staff"


def test_parse_resume_level_default_mid():
    r = {"work": [{"title": "Software Engineer"}]}
    assert _parse_resume_level(r) == "mid"


def test_seniority_fit_matrix():
    assert _seniority_fit("senior", "senior") == "match"
    assert _seniority_fit("staff", "senior") == "stretch"
    assert _seniority_fit("principal", "senior") == "reach"
    assert _seniority_fit("entry", "senior") == "mismatch"
    # missing JD level
    assert _seniority_fit("senior", None) == "match"


def test_location_fit_remote_always_match():
    fit = _location_fit({"location": "Bangalore"}, {"remote_mode": "remote"})
    assert fit == "match"


def test_location_fit_partial_token_overlap():
    fit = _location_fit(
        {"location": "Bangalore, India"}, {"location": "Mumbai, India"},
    )
    assert fit == "partial"


def test_location_fit_mismatch():
    fit = _location_fit(
        {"location": "Bangalore, India"}, {"location": "Berlin, Germany"},
    )
    assert fit == "mismatch"


def test_normalize_weights_default():
    w = _normalize_weights(None)
    assert w == {"skill": 0.6, "seniority": 0.2, "location": 0.2}


def test_normalize_weights_renormalizes():
    w = _normalize_weights({"skill": 2, "seniority": 1, "location": 1})
    s = sum(w.values())
    assert s == pytest.approx(1.0)


def test_sync_run_raises():
    with pytest.raises(NotImplementedError):
        ProfileMatchTool()._run()


@pytest.mark.asyncio
async def test_arun_returns_documented_schema(monkeypatch):
    import rova_agent.tools.registry.profile_match as pm_mod
    monkeypatch.setattr(pm_mod, "_soft_match",
                         lambda missing, rs, **kw: _empty_soft())
    tool = ProfileMatchTool()
    out = await tool._arun(
        resume={"skills": ["python"], "work": [{"title": "Senior SWE"}],
                "location": "Remote"},
        jd={"required_skills": ["python"], "level": "senior",
            "remote_mode": "remote"},
    )
    for k in ("schema_version", "score", "matched_skills", "missing_skills",
              "soft_matched", "seniority_fit", "location_fit",
              "rationale", "weights"):
        assert k in out, f"missing key {k}"
    assert isinstance(out["score"], int)
    assert 0 <= out["score"] <= 100


@pytest.mark.asyncio
async def test_arun_with_weights_override(monkeypatch):
    import rova_agent.tools.registry.profile_match as pm_mod
    monkeypatch.setattr(pm_mod, "_soft_match",
                         lambda missing, rs, **kw: _empty_soft())
    tool = ProfileMatchTool()
    # Resume missing required → low skill score, but weights heavy on location
    out = await tool._arun(
        resume={"skills": ["javascript"], "work": [{"title": "Senior"}],
                "location": "Remote"},
        jd={"required_skills": ["python", "kafka"], "level": "senior",
            "remote_mode": "remote"},
        weights={"skill": 0.1, "seniority": 0.45, "location": 0.45},
    )
    # With low skill weight and full sen+loc match, score should be in 70+
    assert out["score"] >= 70


@pytest.mark.asyncio
async def test_soft_match_real_function_returns_empty_without_keys(monkeypatch):
    """Verify real _soft_match returns empty when embeddings unavailable."""
    from rova_agent.tools.registry.profile_match import _soft_match
    # Force embed_batch to raise (no API key in tests by default)
    import rova_agent.embeddings as emb_mod

    async def boom(_):
        raise ValueError("OPENAI_API_KEY missing")

    monkeypatch.setattr(emb_mod, "embed_batch", boom)
    records, soft_set = await _soft_match({"kafka"}, {"python"})
    assert records == []
    assert soft_set == set()
