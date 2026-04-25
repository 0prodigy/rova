from __future__ import annotations

import json

import pytest

from rova_agent.agents.learner import Learner, LearnerError, _validate_skill
from rova_agent.agents.state import make_initial_state


def _good_skill():
    return {
        "title": "Find SDE roles + tailored cover letters",
        "description": "When the user asks for job leads, search web, fetch JD, draft cover letter.",
        "goal_type": "career.job_apply",
        "plan_template": [
            {"agent": "researcher", "intent_template": "find roles for {target_roles} in {geography}"},
            {"agent": "executor", "intent_template": "draft cover letter using resume"},
            {"agent": "hitl_composer", "intent_template": "compose copy-paste card per role"},
        ],
        "required_tools": ["web_search", "memory_search"],
    }


def _state_with_history():
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="career", goal_kind="career")
    state["history"] = [
        {"step_id": "1", "agent": "researcher", "thought": "x",
         "tool_call": {"tool": "web_search", "args": {}, "action_id": "a", "issued_at": "t"},
         "outcome": {"action_id": "a", "ok": True, "value": {"r": 1}, "error": None, "elapsed_ms": 5},
         "kpi_delta": {}, "ts": "t"},
        {"step_id": "2", "agent": "executor", "thought": "y",
         "tool_call": {"tool": "memory_search", "args": {}, "action_id": "b", "issued_at": "t"},
         "outcome": {"action_id": "b", "ok": True, "value": {"r": 2}, "error": None, "elapsed_ms": 5},
         "kpi_delta": {}, "ts": "t"},
    ]
    return state


@pytest.mark.asyncio
async def test_learner_writes_skill_with_generated_status():
    persisted = {}

    async def fake_persist(*, skill_id, user_id, skill, embedding):
        persisted.update({"skill_id": skill_id, "user_id": user_id,
                          "skill": skill, "embedding": embedding})

    async def fake_llm(**kwargs):
        return json.dumps(_good_skill())

    async def fake_embed(text):
        return [0.0] * 1536

    learner = Learner(llm_chat_fn=fake_llm, embed_fn=fake_embed, persist_fn=fake_persist)
    state = _state_with_history()
    out = await learner.run(state)
    assert persisted["skill"]["title"].startswith("Find SDE")
    assert persisted["embedding"] == [0.0] * 1536
    assert len(out["learned_patterns"]) == 1
    last = out["history"][-1]
    assert last["agent"] == "learner"
    assert last["outcome"]["ok"] is True


@pytest.mark.asyncio
async def test_learner_skips_when_llm_says_skip():
    async def fake_llm(**kwargs):
        return json.dumps({"skip": True, "reason": "no useful pattern"})

    persisted = {"called": False}

    async def fake_persist(**kwargs):
        persisted["called"] = True

    learner = Learner(llm_chat_fn=fake_llm, embed_fn=None, persist_fn=fake_persist)
    out = await learner.run(_state_with_history())
    assert persisted["called"] is False
    last = out["history"][-1]
    assert last["outcome"]["value"] == {"skipped": True}


@pytest.mark.asyncio
async def test_learner_returns_no_skill_when_history_empty():
    async def fake_llm(**kwargs):
        raise AssertionError("LLM must not be called for empty history")

    learner = Learner(llm_chat_fn=fake_llm)
    state = make_initial_state(run_id="r", user_id="u", goal_prompt="x")
    out = await learner.run(state)
    assert out is state or out == state


@pytest.mark.asyncio
async def test_learner_records_persist_failure_in_history():
    async def fake_llm(**kwargs):
        return json.dumps(_good_skill())

    async def failing_persist(**kwargs):
        raise RuntimeError("db down")

    learner = Learner(llm_chat_fn=fake_llm, embed_fn=None, persist_fn=failing_persist)
    out = await learner.run(_state_with_history())
    last = out["history"][-1]
    assert last["outcome"]["ok"] is False
    assert "db down" in (last["outcome"]["error"] or "")


def test_validate_skill_accepts_skip_flag():
    _validate_skill({"skip": True}, observed_tools=set())  # no raise


def test_validate_skill_rejects_missing_fields():
    with pytest.raises(LearnerError):
        _validate_skill({"title": "x"}, observed_tools={"web_search"})


def test_validate_skill_rejects_empty_template():
    skill = _good_skill()
    skill["plan_template"] = []
    with pytest.raises(LearnerError):
        _validate_skill(skill, observed_tools={"web_search", "memory_search"})
