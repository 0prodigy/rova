"""
tests/tools/test_jd_parse.py — T-CODER-02 jd_parse tool test suite.

Coverage (8 tests):
  1. Args validator: rejects empty (neither jd_text nor url)
  2. Args validator: rejects both supplied
  3. Args validator: accepts jd_text-only and url-only
  4. _arun via jd_text: mocked llm_chat → structured output
  5. _arun via url: mocked httpx.AsyncClient.get + llm_chat → structured output
  6. _arun via url: HTTP non-200 → structured error payload
  7. Malformed LLM JSON → structured error payload
  8. Salary edge cases: '$160k–$200k', 'Up to $250,000', missing → normalised
  9. _run raises NotImplementedError("async-only")

No live HTTP, no live LLM — all egress is mocked.
"""

from __future__ import annotations

from typing import Any

import pytest
from pydantic import ValidationError

from rova_agent.tools.registry import jd_parse as jd_parse_mod
from rova_agent.tools.registry.jd_parse import JdParseArgs, Tool


# ── Args validator tests ─────────────────────────────────────────────────────


def test_args_rejects_empty():
    with pytest.raises(ValidationError):
        JdParseArgs()


def test_args_rejects_both():
    with pytest.raises(ValidationError):
        JdParseArgs(jd_text="hello", url="https://example.com/job/1")


def test_args_accepts_either():
    a = JdParseArgs(jd_text="some text")
    assert a.jd_text == "some text" and a.url is None
    b = JdParseArgs(url="https://example.com/job/1")
    assert b.url == "https://example.com/job/1" and b.jd_text is None


# ── Helpers ─────────────────────────────────────────────────────────────────


def _make_fake_llm(payload_str: str):
    """Build an async fake for rova_agent.llm.llm_chat returning a fixed string."""

    async def fake(**kwargs: Any) -> str:
        # Surface that the right role was used for traceability.
        assert kwargs.get("role") == "rova-classify"
        return payload_str

    return fake


GOOD_JSON = """
{
  "title": "Senior Backend Engineer",
  "company": "Acme",
  "location": "San Francisco, CA",
  "remote_mode": "hybrid",
  "level": "senior",
  "salary": {"min": 180000, "max": 240000, "currency": "USD"},
  "required_skills": ["python", "postgres"],
  "nice_to_have": ["kafka"],
  "responsibilities": ["build apis", "on-call rotation"]
}
"""


# ── _run is async-only ─────────────────────────────────────────────────────


def test_run_raises_not_implemented():
    tool = Tool()
    with pytest.raises(NotImplementedError):
        tool._run(jd_text="hello")


# ── jd_text path ────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_jd_text_path_returns_structured(monkeypatch):
    monkeypatch.setattr(jd_parse_mod, "llm_chat", _make_fake_llm(GOOD_JSON))
    tool = Tool()
    out = await tool.ainvoke({"jd_text": "We are hiring a senior backend engineer..."})
    assert out["ok"] is True
    assert out["schema_version"] == "v1"
    assert out["title"] == "Senior Backend Engineer"
    assert out["company"] == "Acme"
    assert out["remote_mode"] == "hybrid"
    assert out["level"] == "senior"
    assert out["salary"] == {"min": 180000, "max": 240000, "currency": "USD"}
    assert "python" in out["required_skills"]
    assert out["raw_text"].startswith("We are hiring")


# ── url path with mocked HTTP fetch ────────────────────────────────────────


class _FakeResponse:
    def __init__(self, status_code: int, text: str):
        self.status_code = status_code
        self.text = text


class _FakeAsyncClient:
    """Stand-in for httpx.AsyncClient — captures the GET and returns canned data."""

    instances: list["_FakeAsyncClient"] = []

    def __init__(self, *args: Any, **kwargs: Any):
        self.kwargs = kwargs
        self.last_url: str | None = None
        self._response = getattr(_FakeAsyncClient, "_next_response", None)
        _FakeAsyncClient.instances.append(self)

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc: Any):
        return False

    async def get(self, url: str, *args: Any, **kwargs: Any):
        self.last_url = url
        if self._response is None:
            raise RuntimeError("no fake response configured")
        return self._response


CANNED_HTML = """
<html>
  <head><title>Job</title><script>alert('x')</script></head>
  <body>
    <h1>Senior Backend Engineer</h1>
    <p>Acme is hiring in San Francisco, CA (hybrid).</p>
    <ul><li>Python</li><li>Postgres</li></ul>
    <style>.foo{}</style>
  </body>
</html>
"""


@pytest.mark.asyncio
async def test_url_path_returns_structured(monkeypatch):
    _FakeAsyncClient._next_response = _FakeResponse(200, CANNED_HTML)
    _FakeAsyncClient.instances = []
    monkeypatch.setattr(jd_parse_mod.httpx, "AsyncClient", _FakeAsyncClient)
    monkeypatch.setattr(jd_parse_mod, "llm_chat", _make_fake_llm(GOOD_JSON))

    tool = Tool()
    out = await tool.ainvoke({"url": "https://example.com/jobs/42"})

    assert out["ok"] is True
    assert out["title"] == "Senior Backend Engineer"
    # raw_text was stripped — no <script>/<style> bleed-through
    assert "alert(" not in out["raw_text"]
    assert ".foo{" not in out["raw_text"]
    assert "Senior Backend Engineer" in out["raw_text"]
    # Verify the GET was actually issued at our URL
    assert _FakeAsyncClient.instances[0].last_url == "https://example.com/jobs/42"


@pytest.mark.asyncio
async def test_url_path_non_200_returns_error(monkeypatch):
    _FakeAsyncClient._next_response = _FakeResponse(503, "service unavailable")
    _FakeAsyncClient.instances = []
    monkeypatch.setattr(jd_parse_mod.httpx, "AsyncClient", _FakeAsyncClient)
    # llm_chat MUST NOT be called on the error path — point at a sentinel.
    async def boom(**_: Any) -> str:
        raise AssertionError("llm_chat should not be reached on http error")
    monkeypatch.setattr(jd_parse_mod, "llm_chat", boom)

    tool = Tool()
    out = await tool.ainvoke({"url": "https://example.com/jobs/42"})
    assert out["ok"] is False
    assert out["schema_version"] == "v1"
    assert "503" in out["reason"]


# ── Malformed LLM JSON ────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_malformed_llm_json_returns_error(monkeypatch):
    monkeypatch.setattr(
        jd_parse_mod, "llm_chat", _make_fake_llm("this is not json at all")
    )
    tool = Tool()
    out = await tool.ainvoke({"jd_text": "Some posting text"})
    assert out["ok"] is False
    assert out["schema_version"] == "v1"
    assert "malformed" in out["reason"].lower()
    assert out["raw_text"] == "Some posting text"


# ── Salary parsing edge cases ─────────────────────────────────────────────


@pytest.mark.asyncio
async def test_salary_edge_cases(monkeypatch):
    # LLM returns string-typed salary numbers + missing currency — tool normalises.
    edgy = """
    {
      "title": "Ops",
      "company": "X",
      "location": "Remote",
      "remote_mode": "remote",
      "level": "mid",
      "salary": {"min": "$160k", "max": "$200,000", "currency": null},
      "required_skills": [],
      "nice_to_have": [],
      "responsibilities": []
    }
    """
    monkeypatch.setattr(jd_parse_mod, "llm_chat", _make_fake_llm(edgy))
    tool = Tool()
    out = await tool.ainvoke({"jd_text": "Pays $160k–$200,000 a year"})
    assert out["ok"] is True
    assert out["salary"] == {"min": 160000, "max": 200000, "currency": None}

    # "Up to $250,000" → only max set, min null
    only_max = """
    {
      "title": "Ops", "company": "X", "location": "R",
      "remote_mode": "unknown", "level": "unknown",
      "salary": {"min": null, "max": 250000, "currency": "USD"},
      "required_skills": [], "nice_to_have": [], "responsibilities": []
    }
    """
    monkeypatch.setattr(jd_parse_mod, "llm_chat", _make_fake_llm(only_max))
    out2 = await tool.ainvoke({"jd_text": "Up to $250,000"})
    assert out2["salary"] == {"min": None, "max": 250000, "currency": "USD"}

    # Missing salary key entirely → defaulted
    no_salary = """
    {
      "title": "Ops", "company": "X", "location": "R",
      "remote_mode": "unknown", "level": "unknown",
      "required_skills": [], "nice_to_have": [], "responsibilities": []
    }
    """
    monkeypatch.setattr(jd_parse_mod, "llm_chat", _make_fake_llm(no_salary))
    out3 = await tool.ainvoke({"jd_text": "salary unspecified"})
    assert out3["salary"] == {"min": None, "max": None, "currency": None}
