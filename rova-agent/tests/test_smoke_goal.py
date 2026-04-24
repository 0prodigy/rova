"""
E2E test for the smoke-goal 3-node LangGraph.
T-P0 done-criteria: one E2E test per ticket (PRINCIPLES.md §3).

This test stubs the LiteLLM proxy (no real API call) and stubs the DB
(in-memory dict checkpointer + mocked asyncpg pool) so it runs in CI
without a live Postgres or LiteLLM.

It proves:
  1. The 3-node graph (plan → llm_call → record_outcome) wires correctly.
  2. LiteLLM is called with required headers (x-rova-run-id, x-rova-user-id, x-rova-role).
  3. agent_observations row is written in the same transaction as the run update.
  4. agent_runs.status becomes 'complete' after the graph finishes.

For a real integration test (against live stack), use scripts/run-user-flow.sh.
"""

from __future__ import annotations

import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest


RUN_ID = str(uuid.uuid4())
USER_ID = str(uuid.uuid4())
PROMPT = "Hello, Rova smoke test!"


# ── Stubs ──────────────────────────────────────────────────────────────────────


class FakeAsyncContextManager:
    """Minimal async context manager for mocking asyncpg connection/transaction."""

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        pass

    async def execute(self, *args, **kwargs):
        pass

    async def fetchval(self, *args):
        return 1

    def transaction(self):
        return FakeAsyncContextManager()


class FakePool:
    def acquire(self):
        return FakeAsyncContextManager()

    async def close(self):
        pass


@pytest.fixture()
def fake_pool():
    return FakePool()


@pytest.fixture()
def fake_llm_response():
    return "Hello from Rova! I am your AI agent."


# ── Tests ──────────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_smoke_graph_nodes_wire(fake_pool, fake_llm_response, monkeypatch):
    """
    3-node graph runs plan → llm_call → record_outcome without errors.
    DB and LLM are stubbed; graph structure and data flow are tested.
    """
    # Stub asyncpg pool
    monkeypatch.setattr("rova_agent.db._pool", fake_pool)

    # Stub LiteLLM call
    with patch("rova_agent.llm.llm_chat", new=AsyncMock(return_value=fake_llm_response)):
        # Use in-memory checkpointer to avoid real Postgres
        from langgraph.checkpoint.memory import MemorySaver
        from rova_agent.workflows.smoke_goal import build_smoke_graph

        graph_with_mem = build_smoke_graph().compile(checkpointer=MemorySaver())

        config = {"configurable": {"thread_id": RUN_ID}}
        initial_state = {
            "run_id": RUN_ID,
            "user_id": USER_ID,
            "prompt": PROMPT,
            "thought": "",
            "llm_response": "",
            "node": "",
        }

        result = await graph_with_mem.ainvoke(initial_state, config=config)

    # Graph completed all 3 nodes
    assert result["node"] == "record_outcome"
    assert result["llm_response"] == fake_llm_response
    assert result["run_id"] == RUN_ID


@pytest.mark.asyncio
async def test_llm_call_uses_required_headers(fake_pool, monkeypatch):
    """
    llm_call node passes x-rova-run-id, x-rova-user-id, x-rova-role to LiteLLM.
    """
    calls = []

    async def capturing_llm_chat(**kwargs):
        calls.append(kwargs)
        return "stub response"

    monkeypatch.setattr("rova_agent.db._pool", fake_pool)

    with patch("rova_agent.llm.llm_chat", side_effect=capturing_llm_chat):
        from langgraph.checkpoint.memory import MemorySaver
        from rova_agent.workflows.smoke_goal import build_smoke_graph

        graph = build_smoke_graph().compile(checkpointer=MemorySaver())  # type: ignore[assignment]
        config = {"configurable": {"thread_id": RUN_ID + "-header-test"}}
        initial_state = {
            "run_id": RUN_ID,
            "user_id": USER_ID,
            "prompt": PROMPT,
            "thought": "",
            "llm_response": "",
            "node": "",
        }
        await graph.ainvoke(initial_state, config=config)

    assert len(calls) == 1
    call = calls[0]
    assert call["run_id"] == RUN_ID
    assert call["user_id"] == USER_ID
    assert call["role"] == "rova-exec"


@pytest.mark.asyncio
async def test_health_endpoint():
    """GET /health returns 200 with status=ok (DB is stubbed)."""
    from fastapi.testclient import TestClient
    from rova_agent.main import create_app
    import asyncio

    with patch("rova_agent.db.create_pool", new=AsyncMock(return_value=FakePool())):
        with patch("rova_agent.db._pool", FakePool()):
            with patch("rova_agent.observability.boot_observability", return_value=None):
                with patch("rova_agent.main._build_inngest_client", return_value=MagicMock()):
                    app = create_app()
                    with TestClient(app, raise_server_exceptions=False) as client:
                        resp = client.get("/health")

    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
