"""Unit tests for T-CODER-08 LinkedInJobsSearchTool.

All HTTP calls are intercepted by httpx.MockTransport — no real network.
"""

from __future__ import annotations

from typing import Any

import httpx
import pytest

from rova_agent.tools.registry import linkedin_jobs_search as ljs_mod
from rova_agent.tools.registry.linkedin_jobs_search import Tool as LinkedInJobsSearchTool


# ── HTML fixtures ────────────────────────────────────────────────────────────


THREE_CARD_HTML = """
<ul>
  <li class="base-card relative">
    <a class="base-card__full-link" href="https://www.linkedin.com/jobs/view/staff-backend-engineer-at-acme-3814729571?refId=abc">
      <span class="sr-only">Staff Backend Engineer</span>
    </a>
    <h3 class="base-search-card__title">Staff Backend Engineer</h3>
    <h4 class="base-search-card__subtitle">
      <a href="https://www.linkedin.com/company/acme">Acme Corp</a>
    </h4>
    <span class="job-search-card__location">San Francisco, CA</span>
    <time class="job-search-card__listdate" datetime="2026-04-22">3 days ago</time>
  </li>
  <li class="base-card relative">
    <a class="base-card__full-link" href="https://www.linkedin.com/jobs/view/senior-platform-engineer-at-globex-3814729572?utm=foo">
      <span class="sr-only">Senior Platform Engineer</span>
    </a>
    <h3 class="base-search-card__title">Senior Platform Engineer</h3>
    <h4 class="base-search-card__subtitle">Globex</h4>
    <span class="job-search-card__location">Remote</span>
    <time class="job-search-card__listdate">2 hours ago</time>
  </li>
  <li class="base-card relative">
    <a class="base-card__full-link" href="https://www.linkedin.com/jobs/view/3814729573">
      <span class="sr-only">Site Reliability Engineer</span>
    </a>
    <h3 class="base-search-card__title">Site Reliability Engineer</h3>
    <h4 class="base-search-card__subtitle">Initech</h4>
    <span class="job-search-card__location">New York, NY</span>
    <time class="job-search-card__listdate">1 week ago</time>
  </li>
</ul>
"""


# Two cards: the first is missing its <a> tag entirely and should be skipped.
MALFORMED_HTML = """
<ul>
  <li class="base-card relative">
    <h3 class="base-search-card__title">Broken Card With No Link</h3>
    <h4 class="base-search-card__subtitle">Mystery Co</h4>
    <span class="job-search-card__location">Nowhere</span>
  </li>
  <li class="base-card relative">
    <a class="base-card__full-link" href="https://www.linkedin.com/jobs/view/valid-3814700001">
      <span class="sr-only">Valid Job</span>
    </a>
    <h3 class="base-search-card__title">Valid Engineer</h3>
    <h4 class="base-search-card__subtitle">RealCo</h4>
    <span class="job-search-card__location">Austin, TX</span>
    <time class="job-search-card__listdate">5 days ago</time>
  </li>
</ul>
"""


# ── Helpers ──────────────────────────────────────────────────────────────────


def _install_transport(monkeypatch: pytest.MonkeyPatch, handler) -> None:
    """Patch httpx.AsyncClient so it always uses our MockTransport."""
    transport = httpx.MockTransport(handler)
    real_async_client = httpx.AsyncClient

    def _factory(*args: Any, **kwargs: Any) -> httpx.AsyncClient:
        kwargs["transport"] = transport
        return real_async_client(*args, **kwargs)

    monkeypatch.setattr(ljs_mod.httpx, "AsyncClient", _factory)


# ── Tests ────────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_three_jobs_parse_correctly(monkeypatch: pytest.MonkeyPatch) -> None:
    """A 3-card HTML payload parses into 3 normalized jobs."""

    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["params"] = dict(request.url.params)
        assert request.url.path == "/jobs-guest/jobs/api/seeMoreJobPostings/search"
        return httpx.Response(200, text=THREE_CARD_HTML)

    _install_transport(monkeypatch, handler)

    tool = LinkedInJobsSearchTool()
    out = await tool._arun(query="backend engineer")

    assert out["source"] == "linkedin"
    assert out["count"] == 3
    assert len(out["jobs"]) == 3

    titles = [j["title"] for j in out["jobs"]]
    assert titles == [
        "Staff Backend Engineer",
        "Senior Platform Engineer",
        "Site Reliability Engineer",
    ]
    companies = [j["company"] for j in out["jobs"]]
    assert "Acme Corp" in companies[0]
    assert companies[1] == "Globex"
    assert companies[2] == "Initech"

    locations = [j["location"] for j in out["jobs"]]
    assert locations == ["San Francisco, CA", "Remote", "New York, NY"]

    # IDs extracted from URL slug.
    ids = [j["id"] for j in out["jobs"]]
    assert ids == ["3814729571", "3814729572", "3814729573"]

    # URLs are stripped of query strings.
    for j in out["jobs"]:
        assert "?" not in j["url"]
        assert j["url"].startswith("https://www.linkedin.com/jobs/view/")

    # jd_text intentionally null on this endpoint.
    assert all(j["jd_text"] is None for j in out["jobs"])

    # The keywords arg flowed through.
    assert captured["params"]["keywords"] == "backend engineer"


@pytest.mark.asyncio
async def test_remote_filter_sets_f_wt(monkeypatch: pytest.MonkeyPatch) -> None:
    """`remote='remote'` adds f_WT=2 to the query string."""

    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["params"] = dict(request.url.params)
        return httpx.Response(200, text=THREE_CARD_HTML)

    _install_transport(monkeypatch, handler)

    tool = LinkedInJobsSearchTool()
    await tool._arun(query="engineer", remote="remote")

    assert captured["params"]["f_WT"] == "2"


@pytest.mark.asyncio
async def test_posted_within_sets_f_tpr(monkeypatch: pytest.MonkeyPatch) -> None:
    """`posted_within='7d'` adds f_TPR=r604800 to the query string."""

    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["params"] = dict(request.url.params)
        return httpx.Response(200, text=THREE_CARD_HTML)

    _install_transport(monkeypatch, handler)

    tool = LinkedInJobsSearchTool()
    await tool._arun(query="engineer", posted_within="7d")

    assert captured["params"]["f_TPR"] == "r604800"


@pytest.mark.asyncio
async def test_429_returns_blocked(monkeypatch: pytest.MonkeyPatch) -> None:
    """HTTP 429 yields a structured `error: 'blocked'` payload (no exception)."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, text="rate limited")

    _install_transport(monkeypatch, handler)

    tool = LinkedInJobsSearchTool()
    out = await tool._arun(query="engineer")

    assert out["source"] == "linkedin"
    assert out["jobs"] == []
    assert out["count"] == 0
    assert out["error"] == "blocked"
    assert out["status"] == 429


@pytest.mark.asyncio
async def test_999_returns_blocked(monkeypatch: pytest.MonkeyPatch) -> None:
    """HTTP 999 (LinkedIn's bot-block code) yields `error: 'blocked'`."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(999, text="Request denied")

    _install_transport(monkeypatch, handler)

    tool = LinkedInJobsSearchTool()
    out = await tool._arun(query="engineer")

    assert out["error"] == "blocked"
    assert out["status"] == 999
    assert out["jobs"] == []


@pytest.mark.asyncio
async def test_empty_html_returns_no_results(monkeypatch: pytest.MonkeyPatch) -> None:
    """An empty HTML body yields `error: 'no_results'`."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text="")

    _install_transport(monkeypatch, handler)

    tool = LinkedInJobsSearchTool()
    out = await tool._arun(query="engineer")

    assert out["source"] == "linkedin"
    assert out["error"] == "no_results"
    assert out["jobs"] == []
    assert out["count"] == 0


@pytest.mark.asyncio
async def test_malformed_card_skipped_valid_returned(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Cards missing required fields are skipped; valid cards still parse."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text=MALFORMED_HTML)

    _install_transport(monkeypatch, handler)

    tool = LinkedInJobsSearchTool()
    out = await tool._arun(query="engineer")

    assert out["count"] == 1
    assert out["jobs"][0]["title"] == "Valid Engineer"
    assert out["jobs"][0]["company"] == "RealCo"
    assert out["jobs"][0]["id"] == "3814700001"


def test_sync_run_raises() -> None:
    """Sync `_run` is not implemented; only async path is supported."""
    tool = LinkedInJobsSearchTool()
    with pytest.raises(NotImplementedError):
        tool._run(query="engineer")
