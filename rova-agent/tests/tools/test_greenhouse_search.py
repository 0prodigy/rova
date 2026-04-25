"""Tests for rova_agent.tools.registry.greenhouse_search.

All HTTP traffic is mocked via httpx.MockTransport — no real network calls.
"""

from __future__ import annotations

import json
from typing import Any

import httpx
import pytest

from rova_agent.tools.registry.greenhouse_search import Tool as GreenhouseSearchTool


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------


def _job(
    *,
    job_id: int,
    title: str,
    location: str,
    content: str = "<p>Default JD body.</p>",
    updated_at: str = "2026-04-20T12:34:56Z",
    absolute_url: str | None = None,
) -> dict[str, Any]:
    return {
        "id": job_id,
        "title": title,
        "location": {"name": location},
        "content": content,
        "updated_at": updated_at,
        "absolute_url": absolute_url
        or f"https://boards.greenhouse.io/example/jobs/{job_id}",
    }


def _make_client(handler) -> httpx.AsyncClient:
    transport = httpx.MockTransport(handler)
    return httpx.AsyncClient(transport=transport, timeout=5.0)


def _ok_handler(jobs: list[dict[str, Any]]):
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.host == "boards-api.greenhouse.io"
        assert request.url.path.startswith("/v1/boards/")
        assert request.url.params.get("content") == "true"
        return httpx.Response(200, json={"jobs": jobs, "meta": {"total": len(jobs)}})

    return handler


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_returns_all_jobs_when_no_filter():
    jobs = [
        _job(job_id=1, title="Backend Engineer", location="Remote (US)"),
        _job(job_id=2, title="Frontend Engineer", location="New York, NY"),
        _job(job_id=3, title="Product Manager", location="San Francisco, CA"),
    ]
    client = _make_client(_ok_handler(jobs))
    tool = GreenhouseSearchTool()

    try:
        result = await tool._arun(board_token="example", _client=client)
    finally:
        await client.aclose()

    assert result["source"] == "greenhouse"
    assert result["count"] == 3
    assert len(result["jobs"]) == 3
    titles = [j["title"] for j in result["jobs"]]
    assert titles == ["Backend Engineer", "Frontend Engineer", "Product Manager"]
    # Company defaults to board_token
    assert all(j["company"] == "example" for j in result["jobs"])
    # No error key on success
    assert "error" not in result


@pytest.mark.asyncio
async def test_query_filter_matches_title_substring_case_insensitive():
    jobs = [
        _job(job_id=1, title="Backend Engineer", location="Remote"),
        _job(job_id=2, title="Designer", location="Remote"),
        _job(job_id=3, title="Senior Engineer, Platform", location="Remote"),
    ]
    client = _make_client(_ok_handler(jobs))
    tool = GreenhouseSearchTool()

    try:
        result = await tool._arun(
            board_token="example", query="ENGINEER", _client=client
        )
    finally:
        await client.aclose()

    assert result["count"] == 2
    titles = sorted(j["title"] for j in result["jobs"])
    assert titles == ["Backend Engineer", "Senior Engineer, Platform"]


@pytest.mark.asyncio
async def test_location_filter_substring_remote():
    jobs = [
        _job(job_id=1, title="Eng A", location="Remote (US)"),
        _job(job_id=2, title="Eng B", location="New York, NY"),
        _job(job_id=3, title="Eng C", location="Remote - EMEA"),
    ]
    client = _make_client(_ok_handler(jobs))
    tool = GreenhouseSearchTool()

    try:
        result = await tool._arun(
            board_token="example", location="remote", _client=client
        )
    finally:
        await client.aclose()

    assert result["count"] == 2
    ids = sorted(j["id"] for j in result["jobs"])
    assert ids == ["1", "3"]
    assert all("remote" in j["location"].lower() for j in result["jobs"])


@pytest.mark.asyncio
async def test_404_unknown_board_returns_structured_error():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404, json={"error": "Board not found"})

    client = _make_client(handler)
    tool = GreenhouseSearchTool()

    try:
        result = await tool._arun(
            board_token="this-board-does-not-exist", _client=client
        )
    finally:
        await client.aclose()

    assert result == {
        "jobs": [],
        "count": 0,
        "source": "greenhouse",
        "error": "board_not_found",
    }


@pytest.mark.asyncio
async def test_html_stripped_from_jd_text():
    raw_html = (
        "<p>We are hiring a <strong>Backend Engineer</strong>.</p>"
        "<ul><li>Python</li><li>Postgres</li></ul>"
    )
    jobs = [_job(job_id=42, title="Backend Engineer", location="Remote", content=raw_html)]
    client = _make_client(_ok_handler(jobs))
    tool = GreenhouseSearchTool()

    try:
        result = await tool._arun(board_token="example", _client=client)
    finally:
        await client.aclose()

    assert result["count"] == 1
    jd = result["jobs"][0]["jd_text"]
    assert "<p>" not in jd
    assert "<strong>" not in jd
    assert "<li>" not in jd
    assert "Backend Engineer" in jd
    assert "Python" in jd
    assert "Postgres" in jd


@pytest.mark.asyncio
async def test_non_200_non_404_returns_status_in_error():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, text="Service Unavailable")

    client = _make_client(handler)
    tool = GreenhouseSearchTool()

    try:
        result = await tool._arun(board_token="example", _client=client)
    finally:
        await client.aclose()

    assert result["jobs"] == []
    assert result["count"] == 0
    assert result["source"] == "greenhouse"
    assert result["error"] == "http_503"


@pytest.mark.asyncio
async def test_limit_truncates_results():
    jobs = [
        _job(job_id=i, title=f"Engineer {i}", location="Remote") for i in range(1, 11)
    ]
    client = _make_client(_ok_handler(jobs))
    tool = GreenhouseSearchTool()

    try:
        result = await tool._arun(board_token="example", limit=3, _client=client)
    finally:
        await client.aclose()

    assert result["count"] == 3
    assert len(result["jobs"]) == 3


def test_sync_run_raises_not_implemented():
    tool = GreenhouseSearchTool()
    with pytest.raises(NotImplementedError):
        tool._run(board_token="example")


def test_args_schema_defaults():
    from rova_agent.tools.registry.greenhouse_search import GreenhouseArgs

    args = GreenhouseArgs(board_token="stripe")
    assert args.query is None
    assert args.location is None
    assert args.limit == 25
