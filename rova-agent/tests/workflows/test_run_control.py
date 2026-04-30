"""
Unit tests for workflows.run_control (W1-T4).

Each handler:
  * happy path
  * illegal-state path
  * (resume) checkpointer-missing path
"""
from __future__ import annotations

import uuid
from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock, patch

import pytest


# ── Fakes ────────────────────────────────────────────────────────────────────


class FakeConn:
    """Minimal asyncpg connection fake. Returns scripted rows in order; the
    test populates `store['rows']` in the order the handler calls fetchrow."""

    def __init__(self, store: dict):
        self._store = store
        self._store.setdefault("rows", [])
        self._store.setdefault("execute_calls", [])
        self._store.setdefault("fetchrow_calls", [])

    async def fetchrow(self, sql, *args):
        self._store["fetchrow_calls"].append((sql, args))
        rows = self._store["rows"]
        if not rows:
            return None
        return rows.pop(0)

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


@asynccontextmanager
async def _ck_cm():
    yield MagicMock()


def _row(*, status, user_id):
    return {"user_id": user_id, "status": status}


# ── Resume happy path ────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_resume_paused_bare_resume(store, fake_pool, monkeypatch):
    """A paused run with a checkpoint and no pending node should bare-resume
    and flip status back to running."""
    run_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())
    owner_id = str(uuid.uuid4())
    # row appears twice: once for status check, once for the post-update
    # statement (no — the post-update statement uses execute, not fetchrow).
    store["rows"] = [_row(status="paused", user_id=owner_id)]

    monkeypatch.setattr(
        "rova_agent.db.get_pool", AsyncMock(return_value=fake_pool),
    )

    snap = MagicMock()
    snap.next = ()
    snap.values = {"current_node_id": "n1"}  # checkpoint exists
    fake_graph = MagicMock()
    fake_graph.aget_state = AsyncMock(return_value=snap)
    fake_graph.ainvoke = AsyncMock(return_value={"status": "running"})

    with patch(
        "langgraph.checkpoint.postgres.aio.AsyncPostgresSaver.from_conn_string",
        return_value=_ck_cm(),
    ), patch(
        "rova_agent.agents.graph.build_real_graph",
        return_value=fake_graph,
    ):
        from rova_agent.workflows.run_control import _handle_resume

        result = await _handle_resume(
            run_id=run_id, user_id=user_id, reason="manual",
        )

    assert result["action"] == "bare_resume"
    fake_graph.ainvoke.assert_awaited_once()
    invoke_args, invoke_kwargs = fake_graph.ainvoke.call_args
    assert invoke_args[0] is None  # bare resume passes None
    # status was flipped back to running
    assert any(
        "UPDATE public.agent_runs" in sql and "running" in sql
        for sql, _ in store["execute_calls"]
    )


@pytest.mark.asyncio
async def test_resume_awaiting_human_force_resume(store, fake_pool, monkeypatch):
    """awaiting_human triggers Command(resume={action:force_resume})."""
    run_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())
    owner_id = str(uuid.uuid4())
    store["rows"] = [_row(status="awaiting_human", user_id=owner_id)]

    monkeypatch.setattr(
        "rova_agent.db.get_pool", AsyncMock(return_value=fake_pool),
    )

    snap = MagicMock()
    snap.next = ("hitl_composer",)
    snap.values = {"current_node_id": "n1"}
    fake_graph = MagicMock()
    fake_graph.aget_state = AsyncMock(return_value=snap)
    fake_graph.ainvoke = AsyncMock(return_value={"status": "running"})

    with patch(
        "langgraph.checkpoint.postgres.aio.AsyncPostgresSaver.from_conn_string",
        return_value=_ck_cm(),
    ), patch(
        "rova_agent.agents.graph.build_real_graph",
        return_value=fake_graph,
    ):
        from rova_agent.workflows.run_control import _handle_resume

        result = await _handle_resume(
            run_id=run_id, user_id=user_id, reason="manual",
        )

    assert result["action"] == "force_resume"
    invoke_args, _ = fake_graph.ainvoke.call_args
    cmd = invoke_args[0]
    # Command(resume=...) — check it carries the force_resume payload.
    from langgraph.types import Command
    assert isinstance(cmd, Command)
    assert cmd.resume == {"action": "force_resume", "by": user_id}


# ── Resume illegal-state ─────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_resume_illegal_state_emits_alert(store, fake_pool, monkeypatch):
    """A run in 'running' (not in resumable set) writes an operator_alert
    and exits without invoking the graph."""
    run_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())
    owner_id = str(uuid.uuid4())
    store["rows"] = [_row(status="running", user_id=owner_id)]

    monkeypatch.setattr(
        "rova_agent.db.get_pool", AsyncMock(return_value=fake_pool),
    )

    from rova_agent.workflows.run_control import _handle_resume

    result = await _handle_resume(
        run_id=run_id, user_id=user_id, reason="manual",
    )

    assert result == {"action": "noop", "reason": "illegal_state", "status": "running"}
    # operator_alerts INSERT happened
    assert any(
        "INSERT INTO public.operator_alerts" in sql
        for sql, _ in store["execute_calls"]
    )
    alert_args = next(
        args for sql, args in store["execute_calls"]
        if "INSERT INTO public.operator_alerts" in sql
    )
    assert alert_args[1] == "manual_resume_illegal_state"


# ── Resume no-checkpoint ─────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_resume_no_checkpoint_paused_unstucks_row(
    store, fake_pool, monkeypatch,
):
    """A resumable status (paused) but with empty next + empty values =>
    no checkpoint exists. The handler emits the audit alert AND clears the
    `paused` flag (status→running, paused_at→NULL, resumed_at→now()) so the
    operator's force-resume click is visibly effective in the UI even when
    the graph never reached a savepoint. Awaiting_human / blocked rows are
    NOT auto-unstuck (covered in test_resume_no_checkpoint_blocked_noop).
    """
    run_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())
    owner_id = str(uuid.uuid4())
    store["rows"] = [_row(status="paused", user_id=owner_id)]

    monkeypatch.setattr(
        "rova_agent.db.get_pool", AsyncMock(return_value=fake_pool),
    )

    snap = MagicMock()
    snap.next = ()
    snap.values = {}
    fake_graph = MagicMock()
    fake_graph.aget_state = AsyncMock(return_value=snap)
    fake_graph.ainvoke = AsyncMock()

    with patch(
        "langgraph.checkpoint.postgres.aio.AsyncPostgresSaver.from_conn_string",
        return_value=_ck_cm(),
    ), patch(
        "rova_agent.agents.graph.build_real_graph",
        return_value=fake_graph,
    ):
        from rova_agent.workflows.run_control import _handle_resume

        result = await _handle_resume(
            run_id=run_id, user_id=user_id, reason="manual",
        )

    assert result == {
        "action": "unstuck",
        "reason": "no_checkpoint_paused_unstuck",
    }
    fake_graph.ainvoke.assert_not_awaited()
    # Audit alert still fires for the no-checkpoint path.
    alert_args = next(
        args for sql, args in store["execute_calls"]
        if "INSERT INTO public.operator_alerts" in sql
    )
    assert alert_args[1] == "manual_resume_no_checkpoint"
    # The unstick UPDATE flips status='running' + paused_at=NULL.
    assert any(
        "UPDATE public.agent_runs" in sql
        and "running" in sql
        and "paused_at = NULL" in sql
        for sql, _ in store["execute_calls"]
    )


# ── Pause ────────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_pause_running_run(store, fake_pool, monkeypatch):
    """Pausing a running run flips status='paused' and stamps paused_at."""
    run_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())
    owner_id = str(uuid.uuid4())
    store["rows"] = [_row(status="running", user_id=owner_id)]

    monkeypatch.setattr(
        "rova_agent.db.get_pool", AsyncMock(return_value=fake_pool),
    )

    from rova_agent.workflows.run_control import _handle_pause

    result = await _handle_pause(
        run_id=run_id, user_id=user_id, reason="manual",
    )

    assert result == {"action": "paused", "previous_status": "running"}
    assert any(
        "UPDATE public.agent_runs" in sql and "paused" in sql
        for sql, _ in store["execute_calls"]
    )


@pytest.mark.asyncio
async def test_pause_already_terminal_alerts(store, fake_pool, monkeypatch):
    """Pausing a done run emits pause_already_terminal alert, no UPDATE."""
    run_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())
    owner_id = str(uuid.uuid4())
    store["rows"] = [_row(status="done", user_id=owner_id)]

    monkeypatch.setattr(
        "rova_agent.db.get_pool", AsyncMock(return_value=fake_pool),
    )

    from rova_agent.workflows.run_control import _handle_pause

    result = await _handle_pause(
        run_id=run_id, user_id=user_id, reason="manual",
    )

    assert result["action"] == "noop"
    assert result["reason"] == "terminal_or_paused"
    assert not any(
        "UPDATE public.agent_runs" in sql
        for sql, _ in store["execute_calls"]
    )
    alert_args = next(
        args for sql, args in store["execute_calls"]
        if "INSERT INTO public.operator_alerts" in sql
    )
    assert alert_args[1] == "pause_already_terminal"


# ── Cancel ───────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_cancel_running_run(store, fake_pool, monkeypatch):
    run_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())
    owner_id = str(uuid.uuid4())
    store["rows"] = [_row(status="running", user_id=owner_id)]

    monkeypatch.setattr(
        "rova_agent.db.get_pool", AsyncMock(return_value=fake_pool),
    )

    from rova_agent.workflows.run_control import _handle_cancel

    result = await _handle_cancel(
        run_id=run_id, user_id=user_id, reason="manual",
    )

    assert result == {"action": "cancelled", "previous_status": "running"}
    update = next(
        args for sql, args in store["execute_calls"]
        if "UPDATE public.agent_runs" in sql and "cancelled" in sql
    )
    # last_error includes the user_id
    assert user_id in update[1]


@pytest.mark.asyncio
async def test_cancel_already_terminal_noop(store, fake_pool, monkeypatch):
    run_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())
    owner_id = str(uuid.uuid4())
    store["rows"] = [_row(status="failed", user_id=owner_id)]

    monkeypatch.setattr(
        "rova_agent.db.get_pool", AsyncMock(return_value=fake_pool),
    )

    from rova_agent.workflows.run_control import _handle_cancel

    result = await _handle_cancel(
        run_id=run_id, user_id=user_id, reason="manual",
    )

    assert result["action"] == "noop"
    assert result["reason"] == "already_terminal"
    assert not any(
        "UPDATE public.agent_runs" in sql
        for sql, _ in store["execute_calls"]
    )
