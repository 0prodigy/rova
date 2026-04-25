"""C3 Researcher tests — inject a fake react_runner."""
from __future__ import annotations

import json
import uuid

import pytest

from rova_agent.agents.researcher import Researcher, _extract_findings
from rova_agent.agents.state import make_initial_state


@pytest.mark.asyncio
async def test_researcher_writes_findings_to_history():
    fake_response = json.dumps({
        "findings": [
            {"topic": "SDE roles BLR", "sources": ["https://example.com/job1"],
             "summary": "Senior SDE at BigCo, hybrid"},
            {"topic": "SDE roles BLR", "sources": ["https://example.com/job2"],
             "summary": "Backend role at StartupX"},
        ]
    })

    async def fake_runner(*, system, user, tools, run_id, user_id):
        assert "Research question" in user
        return fake_response

    r = Researcher(tools=[], react_runner=fake_runner)
    state = make_initial_state(run_id=str(uuid.uuid4()), user_id=str(uuid.uuid4()),
                                goal_prompt="career", goal_kind="career")
    state["plan"] = [{"id": "n1", "agent": "researcher",
                      "intent": "find 3 software engineer job postings in Bangalore",
                      "depends_on": [], "status": "pending"}]
    state["current_node_id"] = "n1"
    out = await r.run(state)
    assert out["tick"] == 1
    last = out["history"][-1]
    assert last["agent"] == "researcher"
    assert last["outcome"]["ok"] is True
    findings = last["outcome"]["value"]["findings"]
    assert len(findings) == 2
    assert findings[0]["sources"][0].startswith("https://")


@pytest.mark.asyncio
async def test_researcher_handles_runner_failure_gracefully():
    async def failing_runner(**kwargs):
        raise RuntimeError("egress denied")

    r = Researcher(tools=[], react_runner=failing_runner)
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="x")
    state["plan"] = [{"id": "n1", "agent": "researcher", "intent": "x",
                      "depends_on": [], "status": "pending"}]
    state["current_node_id"] = "n1"
    out = await r.run(state)
    last = out["history"][-1]
    assert last["outcome"]["ok"] is False
    assert "egress denied" in (last["outcome"]["error"] or "")


@pytest.mark.asyncio
async def test_researcher_handles_empty_findings_as_failure():
    async def empty_runner(**kwargs):
        return json.dumps({"findings": [], "ok": False, "reason": "no_results"})

    r = Researcher(tools=[], react_runner=empty_runner)
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="x")
    state["plan"] = [{"id": "n1", "agent": "researcher", "intent": "x",
                      "depends_on": [], "status": "pending"}]
    state["current_node_id"] = "n1"
    out = await r.run(state)
    last = out["history"][-1]
    assert last["outcome"]["ok"] is False


def test_extract_findings_tolerates_fenced_json():
    out = _extract_findings('```json\n{"findings":[{"topic":"a","sources":["https://x"],"summary":"s"}]}\n```')
    assert out["findings"][0]["topic"] == "a"


def test_extract_findings_tolerates_prose_around_json():
    text = 'Here is what I found:\n{"findings": [{"topic": "x", "sources": ["https://y"], "summary": "z"}]}\nThanks.'
    out = _extract_findings(text)
    assert out["findings"][0]["topic"] == "x"


def test_extract_findings_returns_failure_on_non_json():
    out = _extract_findings("absolute garbage")
    assert out["ok"] is False
    assert out["findings"] == []
