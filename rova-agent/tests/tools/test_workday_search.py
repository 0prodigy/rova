"""Unit tests for T-CODER-09 WorkdaySearchTool.

All HTTP calls are intercepted by httpx.MockTransport — no real network.
"""

from __future__ import annotations

import json
from typing import Any

import httpx
import pytest

from rova_agent.tools.registry import workday_search as wd_mod
from rova_agent.tools.registry.workday_search import Tool as WorkdaySearchTool


# ── Fixtures ─────────────────────────────────────────────────────────────────


def _posting(
    *,
    title: str,
    external_path: str,
    location: str = "San Francisco, CA",
    posted_on: str = "Posted Today",
) -> dict[str, Any]:
    return {
        "title": title,
        "externalPath": external_path,
        "locationsText": location,
        "postedOn": posted_on,
        "bulletFields": ["JR-12345"],
    }


THREE_JOBS = {
    "jobPostings": [
        _posting(title="Senior ML Engineer", external_path="/job/SF/Senior-ML-Engineer_JR1"),
        _posting(title="Backend Engineer", external_path="/job/Remote/Backend-Engineer_JR2", location="Remote - US"),
        _posting(title="Product Designer", external_path="/job/NY/Product-Designer_JR3", location="New York, NY"),
    ],
    "total": 3,
}


def _install_transport(monkeypatch: pytest.MonkeyPatch, handler) -> None:
    """Patch httpx.AsyncClient so it always uses our MockTransport."""
    transport = httpx.MockTransport(handler)
    real_async_client = httpx.AsyncClient

    def _factory(*args: Any, **kwargs: Any) -> httpx.AsyncClient:
        kwargs["transport"] = transport
        return real_async_client(*args, **kwargs)

    monkeypatch.setattr(wd_mod.httpx, "AsyncClient", _factory)


# ── Tests ────────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_three_jobs_parsed(monkeypatch: pytest.MonkeyPatch) -> None:
    """3-job JSON fixture → 3 jobs parsed with correct shape."""

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "POST"
        assert request.url.path == "/wday/cxs/salesforce/External/jobs"
        return httpx.Response(200, json=THREE_JOBS)

    _install_transport(monkeypatch, handler)

    tool = WorkdaySearchTool()
    out = await tool._arun(tenant="salesforce")

    assert out["source"] == "workday"
    assert out["count"] == 3
    assert len(out["jobs"]) == 3
    titles = [j["title"] for j in out["jobs"]]
    assert "Senior ML Engineer" in titles
    j0 = out["jobs"][0]
    assert j0["company"] == "salesforce"
    assert j0["id"] == "/job/SF/Senior-ML-Engineer_JR1"
    assert j0["url"] == "https://salesforce.wd1.myworkdayjobs.com/job/SF/Senior-ML-Engineer_JR1"
    assert j0["posted_at"] == "Posted Today"
    assert j0["jd_text"] is None
    assert j0["location"] == "San Francisco, CA"


@pytest.mark.asyncio
async def test_query_sent_in_search_text(monkeypatch: pytest.MonkeyPatch) -> None:
    """The `query` arg is sent as `searchText` in the request body."""

    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["body"] = json.loads(request.content.decode())
        return httpx.Response(200, json=THREE_JOBS)

    _install_transport(monkeypatch, handler)

    tool = WorkdaySearchTool()
    await tool._arun(tenant="salesforce", query="machine learning")

    assert captured["body"]["searchText"] == "machine learning"
    # No location → empty appliedFacets
    assert captured["body"]["appliedFacets"] == {}
    assert captured["body"]["offset"] == 0


@pytest.mark.asyncio
async def test_location_added_to_applied_facets(monkeypatch: pytest.MonkeyPatch) -> None:
    """The `location` arg is added to appliedFacets.locations as a list."""

    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["body"] = json.loads(request.content.decode())
        return httpx.Response(200, json=THREE_JOBS)

    _install_transport(monkeypatch, handler)

    tool = WorkdaySearchTool()
    await tool._arun(tenant="salesforce", location="San Francisco")

    assert captured["body"]["appliedFacets"] == {"locations": ["San Francisco"]}


@pytest.mark.asyncio
async def test_cluster_routing_wd5(monkeypatch: pytest.MonkeyPatch) -> None:
    """`cluster='wd5'` builds the URL with the wd5 subdomain."""

    captured: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["host"] = request.url.host
        captured["path"] = request.url.path
        return httpx.Response(200, json=THREE_JOBS)

    _install_transport(monkeypatch, handler)

    tool = WorkdaySearchTool()
    out = await tool._arun(tenant="nvidia", site="NVIDIAExternalCareerSite", cluster="wd5")

    assert captured["host"] == "nvidia.wd5.myworkdayjobs.com"
    assert captured["path"] == "/wday/cxs/nvidia/NVIDIAExternalCareerSite/jobs"
    # URLs in the result also use wd5
    assert "nvidia.wd5.myworkdayjobs.com" in out["jobs"][0]["url"]


@pytest.mark.asyncio
async def test_404_tenant_not_found(monkeypatch: pytest.MonkeyPatch) -> None:
    """A 404 response yields a structured `tenant_not_found` error."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404, text="Not Found")

    _install_transport(monkeypatch, handler)

    tool = WorkdaySearchTool()
    out = await tool._arun(tenant="does-not-exist")

    assert out["source"] == "workday"
    assert out["count"] == 0
    assert out["jobs"] == []
    assert out["error"] == "tenant_not_found"


@pytest.mark.asyncio
async def test_non_200_status_error(monkeypatch: pytest.MonkeyPatch) -> None:
    """Non-200, non-404 responses surface as `http_<status>`."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, text="Service Unavailable")

    _install_transport(monkeypatch, handler)

    tool = WorkdaySearchTool()
    out = await tool._arun(tenant="salesforce")

    assert out["count"] == 0
    assert out["jobs"] == []
    assert out["error"] == "http_503"


@pytest.mark.asyncio
async def test_bad_response_on_decode_error(monkeypatch: pytest.MonkeyPatch) -> None:
    """JSON decode failure → `error: 'bad_response'`."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=b"not-valid-json{{{", headers={"content-type": "application/json"})

    _install_transport(monkeypatch, handler)

    tool = WorkdaySearchTool()
    out = await tool._arun(tenant="salesforce")

    assert out["source"] == "workday"
    assert out["count"] == 0
    assert out["jobs"] == []
    assert out["error"] == "bad_response"


def test_sync_run_raises() -> None:
    """Sync `_run` is not implemented; only async path is supported."""
    tool = WorkdaySearchTool()
    with pytest.raises(NotImplementedError):
        tool._run(tenant="salesforce")


def test_args_schema_validates() -> None:
    """Args schema accepts expected fields and applies defaults."""
    schema = WorkdaySearchTool().args_schema
    assert schema is not None
    parsed = schema(tenant="salesforce", query="ml", limit=5)
    payload = json.loads(parsed.model_dump_json())
    assert payload["tenant"] == "salesforce"
    assert payload["site"] == "External"
    assert payload["cluster"] == "wd1"
    assert payload["limit"] == 5
