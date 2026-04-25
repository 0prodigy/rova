"""Wave D Coder agent tests — fully mocked LLM + pytest runner + git ops."""
from __future__ import annotations

import json
import shutil
import tempfile
from pathlib import Path

import pytest

from rova_agent.agents.coder import Coder, CoderError, _validate_spec


def _good_spec(tool_name: str = "add_two_numbers") -> dict:
    tool_src = (
        "from langchain_core.tools import BaseTool\n"
        "from pydantic import BaseModel\n\n"
        "class Args(BaseModel):\n"
        "    a: int\n"
        "    b: int\n\n"
        f"class Tool(BaseTool):\n"
        f"    name: str = \"{tool_name}\"\n"
        f"    description: str = \"sum two ints\"\n"
        f"    args_schema: type = Args\n"
        "    def _run(self, a: int, b: int) -> dict:\n"
        "        return {\"sum\": a + b}\n"
        "    async def _arun(self, a: int, b: int) -> dict:\n"
        "        return {\"sum\": a + b}\n"
    )
    test_src = (
        f"from rova_agent.tools.registry.{tool_name} import Tool\n\n"
        f"def test_{tool_name}():\n"
        f"    out = Tool()._run(a=1, b=2)\n"
        "    assert out == {\"sum\": 3}\n"
    )
    return {
        "tool_name": tool_name,
        "tool_module_path": f"rova-agent/src/rova_agent/tools/registry/{tool_name}.py",
        "tool_source": tool_src,
        "test_module_path": f"rova-agent/tests/tools/test_{tool_name}.py",
        "test_source": test_src,
    }


@pytest.mark.asyncio
async def test_coder_writes_files_and_opens_pr_with_injected_git(monkeypatch, tmp_path):
    # Redirect REPO_ROOT to a tmp_path so we don't pollute the real repo
    import rova_agent.agents.coder as coder_mod
    monkeypatch.setattr(coder_mod, "REPO_ROOT", tmp_path)
    (tmp_path / "rova-agent").mkdir()

    git_calls: list = []
    git_ops = {
        "branch": lambda b: git_calls.append(("branch", b)),
        "commit": lambda m: git_calls.append(("commit", m)),
        "push": lambda b: git_calls.append(("push", b)),
        "pr_create": lambda **kw: "https://github.com/x/y/pull/1",
    }

    async def fake_llm(**kwargs):
        return json.dumps(_good_spec())

    async def fake_pytest(*, test_path):
        return True, f"PASSED ({test_path.name})"

    coder = Coder(
        llm_chat_fn=fake_llm,
        run_pytest_fn=fake_pytest,
        git_ops=git_ops,
        existing_tool_names=set(),
    )
    monkeypatch.setenv("GITHUB_TOKEN", "tok")

    result = await coder.run_request(
        request={"request_id": "r-123", "name": "add_two_numbers",
                 "intent": "sum two ints",
                 "example_args": {"a": 1, "b": 2},
                 "example_return": {"sum": 3}},
        run_id="run-1", user_id="user-1",
    )
    assert result.status == "ok"
    assert result.pr_url == "https://github.com/x/y/pull/1"
    assert result.attempts == 1
    assert ("branch", "auto/skill-r-123") in git_calls
    # Files exist
    assert (tmp_path / "rova-agent/src/rova_agent/tools/registry/add_two_numbers.py").exists()
    assert (tmp_path / "rova-agent/tests/tools/test_add_two_numbers.py").exists()


@pytest.mark.asyncio
async def test_coder_skips_pr_when_no_github_token(monkeypatch, tmp_path):
    import rova_agent.agents.coder as coder_mod
    monkeypatch.setattr(coder_mod, "REPO_ROOT", tmp_path)
    monkeypatch.delenv("GITHUB_TOKEN", raising=False)

    git_ops = {
        "branch": lambda b: None,
        "commit": lambda m: None,
        "push": lambda b: None,  # never called
        "pr_create": lambda **kw: "shouldnt_call",
    }

    async def fake_llm(**kwargs):
        return json.dumps(_good_spec("add_x"))

    async def fake_pytest(**kw):
        return True, "PASSED"

    coder = Coder(llm_chat_fn=fake_llm, run_pytest_fn=fake_pytest,
                   git_ops=git_ops, existing_tool_names=set())
    out = await coder.run_request(
        request={"request_id": "abcdef12", "name": "add_x"},
        run_id="r", user_id="u",
    )
    assert out.status == "no_pr"
    assert out.pr_skipped_reason == "no_github_token"
    assert out.branch_name == "auto/skill-abcdef12"


@pytest.mark.asyncio
async def test_coder_writes_stuck_file_after_max_failures(monkeypatch, tmp_path):
    import rova_agent.agents.coder as coder_mod
    monkeypatch.setattr(coder_mod, "REPO_ROOT", tmp_path)
    monkeypatch.setattr(coder_mod, "STUCK_OUT", tmp_path / "stuck")

    async def fake_llm(**kwargs):
        return json.dumps(_good_spec("zz"))

    async def failing_pytest(**kw):
        return False, "FAILED: assert 1 == 2"

    coder = Coder(llm_chat_fn=fake_llm, run_pytest_fn=failing_pytest,
                   existing_tool_names=set())
    out = await coder.run_request(
        request={"request_id": "rid"}, run_id="r", user_id="u",
    )
    assert out.status == "coder_stuck"
    assert out.attempts == 3
    stuck = tmp_path / "stuck" / "coder-stuck-rid.md"
    assert stuck.exists()
    assert "FAILED" in stuck.read_text()


@pytest.mark.asyncio
async def test_coder_recovers_after_first_failed_test(monkeypatch, tmp_path):
    import rova_agent.agents.coder as coder_mod
    monkeypatch.setattr(coder_mod, "REPO_ROOT", tmp_path)

    calls = {"n": 0}

    async def llm_with_recovery(**kwargs):
        calls["n"] += 1
        return json.dumps(_good_spec("mything"))

    pytest_calls = {"n": 0}

    async def pytest_then_pass(**kw):
        pytest_calls["n"] += 1
        if pytest_calls["n"] == 1:
            return False, "FAILED on attempt 1"
        return True, "PASSED on attempt 2"

    coder = Coder(llm_chat_fn=llm_with_recovery, run_pytest_fn=pytest_then_pass,
                   git_ops={"branch": lambda b: None, "commit": lambda m: None,
                            "push": lambda b: None, "pr_create": lambda **kw: None},
                   existing_tool_names=set())
    out = await coder.run_request(
        request={"request_id": "rid2", "name": "mything"},
        run_id="r", user_id="u",
    )
    assert out.attempts == 2
    assert out.status in ("ok", "no_pr")


def test_validate_spec_rejects_missing_basetool():
    bad = _good_spec()
    bad["tool_source"] = "def hello(): pass"
    with pytest.raises(CoderError):
        _validate_spec(bad, existing_tool_names=set())


def test_validate_spec_rejects_collision():
    spec = _good_spec()
    with pytest.raises(CoderError):
        _validate_spec(spec, existing_tool_names={"add_two_numbers"})


def test_validate_spec_rejects_bad_name():
    bad = _good_spec()
    bad["tool_name"] = "Has-Caps"
    with pytest.raises(CoderError):
        _validate_spec(bad, existing_tool_names=set())


@pytest.mark.asyncio
async def test_skill_requested_handler_calls_coder(monkeypatch):
    import rova_agent.inngest_handlers.skill_requested as h
    captured = {}

    class FakeCoder:
        async def run_request(self, *, request, run_id, user_id):
            captured["request"] = request
            from rova_agent.agents.coder import CoderResult
            return CoderResult(
                request_id=request["request_id"],
                tool_name="x",
                branch_name="b", pr_url=None,
                pr_skipped_reason="no_github_token", status="no_pr",
                test_log="ok", attempts=1,
            )

    monkeypatch.setattr(h, "Coder", lambda: FakeCoder())
    out = await h.handle_skill_request(event_data={
        "skill_request_id": "rid", "run_id": "run", "user_id": "u",
        "description": "add",
        "proposed_signature": {"name": "x", "args": {"a": 1}, "returns": {}},
    })
    assert out["status"] == "no_pr"
    assert captured["request"]["request_id"] == "rid"
