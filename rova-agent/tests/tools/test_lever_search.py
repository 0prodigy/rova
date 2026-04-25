"""Unit tests for T-CODER-05 LeverSearchTool.

All HTTP calls are intercepted by httpx.MockTransport — no real network.
"""

from __future__ import annotations

import json
from typing import Any

import httpx
import pytest

from rova_agent.tools.registry import lever_search as ls_mod
from rova_agent.tools.registry.lever_search import Tool as LeverSearchTool


# ── Fixtures ─────────────────────────────────────────────────────────────────


def _posting(
    *,
    id: str,
    title: str,
    location: str = "Remote",
    created_at: int = 1714000000000,
    description_html: str = "<p>Build cool things.</p>",
    lists: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    return {
        "id": id,
        "text": title,
        "categories": {
            "location": location,
            "team": "Engineering",
            "commitment": "Full-time",
        },
        "hostedUrl": f"https://jobs.lever.co/netflix/{id}",
        "applyUrl": f"https://jobs.lever.co/netflix/{id}/apply",
        "createdAt": created_at,
        "description": description_html,
        "lists": lists or [],
    }


THREE_JOBS = [
    _posting(id="aaa-111", title="Senior ML Engineer", location="Los Gatos, CA"),
    _posting(id="bbb-222", title="Backend Engineer", location="Remote - US"),
    _posting(id="ccc-333", title="Product Designer", location="New York, NY"),
]


def _install_transport(monkeypatch: pytest.MonkeyPatch, handler) -> None:
    """Patch httpx.AsyncClient so it always uses our MockTransport."""
    transport = httpx.MockTransport(handler)
    real_async_client = httpx.AsyncClient

    def _factory(*args: Any, **kwargs: Any) -> httpx.AsyncClient:
        kwargs["transport"] = transport
        return real_async_client(*args, **kwargs)

    monkeypatch.setattr(ls_mod.httpx, "AsyncClient", _factory)


# ── Tests ────────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_three_jobs_no_filter(monkeypatch: pytest.MonkeyPatch) -> None:
    """Boards with 3 jobs and no filters return all 3."""

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v0/postings/netflix"
        assert request.url.params.get("mode") == "json"
        return httpx.Response(200, json=THREE_JOBS)

    _install_transport(monkeypatch, handler)

    tool = LeverSearchTool()
    out = await tool._arun(company="netflix")

    assert out["source"] == "lever"
    assert out["count"] == 3
    assert len(out["jobs"]) == 3
    titles = [j["title"] for j in out["jobs"]]
    assert "Senior ML Engineer" in titles
    assert out["jobs"][0]["company"] == "netflix"
    assert out["jobs"][0]["url"].startswith("https://jobs.lever.co/")
    assert out["jobs"][0]["posted_at"] is not None  # ISO formatted


@pytest.mark.asyncio
async def test_query_filter_case_insensitive(monkeypatch: pytest.MonkeyPatch) -> None:
    """`query` filter matches title substring case-insensitively."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=THREE_JOBS)

    _install_transport(monkeypatch, handler)

    tool = LeverSearchTool()
    out = await tool._arun(company="netflix", query="ml")

    assert out["count"] == 1
    assert out["jobs"][0]["id"] == "aaa-111"
    assert out["jobs"][0]["title"] == "Senior ML Engineer"


@pytest.mark.asyncio
async def test_location_filter(monkeypatch: pytest.MonkeyPatch) -> None:
    """`location` filter matches location substring case-insensitively."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=THREE_JOBS)

    _install_transport(monkeypatch, handler)

    tool = LeverSearchTool()
    out = await tool._arun(company="netflix", location="remote")

    assert out["count"] == 1
    assert out["jobs"][0]["id"] == "bbb-222"
    assert "Remote" in out["jobs"][0]["location"]


@pytest.mark.asyncio
async def test_404_company_not_found(monkeypatch: pytest.MonkeyPatch) -> None:
    """A 404 response yields a structured `company_not_found` error."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404, text="Not Found")

    _install_transport(monkeypatch, handler)

    tool = LeverSearchTool()
    out = await tool._arun(company="does-not-exist")

    assert out["source"] == "lever"
    assert out["count"] == 0
    assert out["jobs"] == []
    assert out["error"] == "company_not_found"


@pytest.mark.asyncio
async def test_html_to_plaintext_stripping(monkeypatch: pytest.MonkeyPatch) -> None:
    """HTML in description + lists is stripped to plain text in `jd_text`."""

    posting = _posting(
        id="zzz-999",
        title="Staff Engineer",
        description_html="<p>We are <strong>hiring</strong> a <em>Staff Engineer</em>.</p>",
        lists=[
            {
                "text": "Requirements",
                "content": "<ul><li>Python</li><li>Distributed systems</li></ul>",
            }
        ],
    )

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=[posting])

    _install_transport(monkeypatch, handler)

    tool = LeverSearchTool()
    out = await tool._arun(company="netflix")

    assert out["count"] == 1
    jd = out["jobs"][0]["jd_text"]
    # Tags should be gone
    assert "<p>" not in jd
    assert "<strong>" not in jd
    assert "<li>" not in jd
    # Visible text preserved
    assert "hiring" in jd
    assert "Staff Engineer" in jd
    assert "Python" in jd
    assert "Distributed systems" in jd
    # Section heading text is included
    assert "Requirements" in jd


@pytest.mark.asyncio
async def test_non_200_status_returned(monkeypatch: pytest.MonkeyPatch) -> None:
    """Non-200, non-404 responses surface the status code in the error payload."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, text="Service Unavailable")

    _install_transport(monkeypatch, handler)

    tool = LeverSearchTool()
    out = await tool._arun(company="netflix")

    assert out["count"] == 0
    assert out["jobs"] == []
    assert out["status"] == 503
    assert "non_200" in out["error"]


@pytest.mark.asyncio
async def test_limit_truncates_results(monkeypatch: pytest.MonkeyPatch) -> None:
    """The `limit` arg caps the result set after filtering."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=THREE_JOBS)

    _install_transport(monkeypatch, handler)

    tool = LeverSearchTool()
    out = await tool._arun(company="netflix", limit=2)

    assert out["count"] == 2
    assert len(out["jobs"]) == 2


def test_sync_run_raises() -> None:
    """Sync `_run` is not implemented; only async path is supported."""
    tool = LeverSearchTool()
    with pytest.raises(NotImplementedError):
        tool._run(company="netflix")


# Sanity check that args validation works
def test_args_schema_validates() -> None:
    schema = LeverSearchTool().args_schema
    assert schema is not None
    parsed = schema(company="netflix", query="ml", limit=5)
    payload = json.loads(parsed.model_dump_json())
    assert payload["company"] == "netflix"
    assert payload["limit"] == 5
