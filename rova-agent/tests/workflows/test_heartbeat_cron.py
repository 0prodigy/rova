"""
Unit tests for workflows.heartbeat_cron (W1-T3).

Covers:
  (a) advance heartbeat on a running run — UPDATE row + no stuck obs
  (b) skip terminal runs — SELECT excludes them
  (c) stuck-no-next observation — empty next + empty tasks → obs row
  (d) graceful error on bad checkpointer — counted as errored, no raise
"""
from __future__ import annotations

import uuid
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock, patch

import pytest


# ── Fakes ────────────────────────────────────────────────────────────────────


class FakeConn:
    def __init__(self, store: dict):
        self._store = store
        self._store.setdefault("fetch_calls", [])
        self._store.setdefault("execute_calls", [])
        self._store.setdefault("rows_to_fetch", [])

    async def fetch(self, sql, *args):
        self._store["fetch_calls"].append((sql, args))
        return list(self._store["rows_to_fetch"])

    async def execute(self, sql, *args):
        self._store["execute_calls"].append((sql, args))


class FakePool:
    def __init__(self, store: dict):
        self._store = store

    @asynccontextmanager
    async def _acquire_cm(self):
        yield FakeConn(self._store)

    def acquire(self):
        return self._acquire_cm()


@pytest.fixture()
def store():
    return {}


@pytest.fixture()
def fake_pool(store):
    return FakePool(store)


def _make_state_snap(*, next_nodes=("planner",), values=None, tasks=()):
    snap = MagicMock()
    snap.next = next_nodes
    snap.values = values or {}
    snap.tasks = tasks
    return snap


@asynccontextmanager
async def _ck_cm():
    yield MagicMock()


# ── Tests ────────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_advance_heartbeat_running_run(store, fake_pool, monkeypatch):
    """A running run with a next node and values should update visibility
    columns and not write a stuck observation."""
    run_id = str(uuid.uuid4())
    store["rows_to_fetch"] = [{"id": run_id}]

    monkeypatch.setattr(
        "rova_agent.db.get_pool", AsyncMock(return_value=fake_pool),
    )

    snap = _make_state_snap(
        next_nodes=("executor",),
        values={
            "current_node_id": "n1",
            "current_thought": "running step n1",
            "wait_reason": None,
        },
        tasks=(),
    )
    fake_graph = MagicMock()
    fake_graph.aget_state = AsyncMock(return_value=snap)

    with patch(
        "langgraph.checkpoint.postgres.aio.AsyncPostgresSaver.from_conn_string",
        return_value=_ck_cm(),
    ), patch(
        "rova_agent.agents.graph.build_real_graph",
        return_value=fake_graph,
    ):
        from rova_agent.workflows.heartbeat_cron import _heartbeat_tick

        result = await _heartbeat_tick()

    assert result == {"candidates": 1, "advanced": 1, "stuck": 0, "errored": 0}
    # First execute call is the UPDATE; no stuck-obs INSERT.
    execs = store["execute_calls"]
    assert any("UPDATE public.agent_runs" in sql for sql, _ in execs)
    assert not any(
        "INSERT INTO public.agent_observations" in sql for sql, _ in execs
    )
    # UPDATE bound (run_id, current_node, current_step, current_thought, wait_reason)
    update_sql, update_args = next(
        (sql, args) for sql, args in execs if "UPDATE public.agent_runs" in sql
    )
    assert update_args[0] == run_id
    assert update_args[1] == "executor"          # current_node from next[0]
    assert update_args[2] == "n1"                # current_step from values
    assert update_args[3] == "running step n1"   # current_thought
    assert update_args[4] == "none"              # None coerced to 'none'


@pytest.mark.asyncio
async def test_skip_terminal_runs(store, fake_pool, monkeypatch):
    """Terminal-status filter is built from SKIP_STATUSES; SELECT must
    exclude done/failed/cancelled/paused/queued."""
    store["rows_to_fetch"] = []  # SELECT returns no rows when terminal

    monkeypatch.setattr(
        "rova_agent.db.get_pool", AsyncMock(return_value=fake_pool),
    )

    from rova_agent.workflows.heartbeat_cron import _heartbeat_tick, SKIP_STATUSES

    result = await _heartbeat_tick()

    assert result == {"candidates": 0, "advanced": 0, "stuck": 0, "errored": 0}
    select_sql = store["fetch_calls"][0][0]
    for s in SKIP_STATUSES:
        assert f"'{s}'" in select_sql


@pytest.mark.asyncio
async def test_stuck_no_next_writes_observation(store, fake_pool, monkeypatch):
    """Snapshot with empty next AND empty tasks must produce a
    heartbeat.stuck_no_next observation row."""
    run_id = str(uuid.uuid4())
    store["rows_to_fetch"] = [{"id": run_id}]

    monkeypatch.setattr(
        "rova_agent.db.get_pool", AsyncMock(return_value=fake_pool),
    )

    snap = _make_state_snap(next_nodes=(), values={}, tasks=())
    fake_graph = MagicMock()
    fake_graph.aget_state = AsyncMock(return_value=snap)

    with patch(
        "langgraph.checkpoint.postgres.aio.AsyncPostgresSaver.from_conn_string",
        return_value=_ck_cm(),
    ), patch(
        "rova_agent.agents.graph.build_real_graph",
        return_value=fake_graph,
    ):
        from rova_agent.workflows.heartbeat_cron import _heartbeat_tick

        result = await _heartbeat_tick()

    assert result == {"candidates": 1, "advanced": 0, "stuck": 1, "errored": 0}
    inserts = [
        (sql, args) for sql, args in store["execute_calls"]
        if "INSERT INTO public.agent_observations" in sql
    ]
    assert len(inserts) == 1
    insert_sql, insert_args = inserts[0]
    assert insert_args[0] == run_id
    assert insert_args[2] == "heartbeat.stuck_no_next"


@pytest.mark.asyncio
async def test_bad_checkpointer_is_graceful(store, fake_pool, monkeypatch):
    """If AsyncPostgresSaver.from_conn_string raises, the cron must not
    raise; the row is counted as errored and an observation row attempted."""
    run_id = str(uuid.uuid4())
    store["rows_to_fetch"] = [{"id": run_id}]

    monkeypatch.setattr(
        "rova_agent.db.get_pool", AsyncMock(return_value=fake_pool),
    )

    def _boom(*a, **kw):
        raise RuntimeError("checkpointer boom")

    with patch(
        "langgraph.checkpoint.postgres.aio.AsyncPostgresSaver.from_conn_string",
        side_effect=_boom,
    ):
        from rova_agent.workflows.heartbeat_cron import _heartbeat_tick

        result = await _heartbeat_tick()

    assert result == {"candidates": 1, "advanced": 0, "stuck": 0, "errored": 1}
    # error observation should be attempted with kind='heartbeat.error'
    inserts = [
        args for sql, args in store["execute_calls"]
        if "INSERT INTO public.agent_observations" in sql
    ]
    assert len(inserts) == 1
    assert inserts[0][2] == "heartbeat.error"
