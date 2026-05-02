"""
Tests for system.ui — UISurface engine primitive (Phase 2 Slice 2c).

Real-DB tests are out of scope here (the cross-product RLS isolation
test in tests/test_rls_isolation.py covers that surface against cloud
Supabase when creds are present). These unit tests stub out the
asyncpg pool with an in-memory fake that records SQL + emulates
ui_surface + ui_surface_event semantics, so we can assert:

- get_or_create creates a row with a starter spec when none exists
- get_or_create returns the existing row on the second call
- replace bumps version, persists full spec, writes 'replace' event
- patch applies RFC-6902 ops, bumps version, writes 'patch' event
  with op list payload
- set_data updates only the data section, writes 'set_data' event
- validation rejects spec changes that fail the catalog (no DB write)
- snapshot rule transparently upgrades a patch landing on
  ``version % SNAPSHOT_INTERVAL == 0`` to a replace

The fake DB is intentionally crude — it only models what UISurface
touches. SELECT/UPDATE/INSERT pattern-match on substrings; the
production paths run against asyncpg unchanged.
"""

from __future__ import annotations

import json
import re
import uuid
from contextlib import asynccontextmanager
from typing import Any

import pytest
from system import ui as system_ui
from system.component_schema import SpecValidationError
from system.ui import SNAPSHOT_INTERVAL, UISurface

# ── Fake pool / connection ───────────────────────────────────────────────────


class _FakePool:
    """Tiny in-memory stand-in for asyncpg.Pool tracking ui_surface rows."""

    def __init__(self) -> None:
        # surface_id -> row dict
        self.surfaces: dict[str, dict[str, Any]] = {}
        # list of event row dicts in insert order
        self.events: list[dict[str, Any]] = []

    def acquire(self):
        return _FakeAcquireCM(self)


class _FakeAcquireCM:
    def __init__(self, pool: _FakePool) -> None:
        self.pool = pool

    async def __aenter__(self) -> _FakeConnection:
        return _FakeConnection(self.pool)

    async def __aexit__(self, *_exc) -> None:
        return None


class _FakeConnection:
    def __init__(self, pool: _FakePool) -> None:
        self.pool = pool

    @asynccontextmanager
    async def transaction(self):
        # In-memory fake — no real isolation needed for these tests.
        yield

    async def fetchrow(self, sql: str, *args):
        sql_norm = " ".join(sql.split())
        if "FROM public.ui_surface" in sql_norm and "user_id = $1" in sql_norm:
            user_id, goal_id = args
            for row in self.pool.surfaces.values():
                if row["user_id"] == user_id and row["goal_id"] == goal_id:
                    return {
                        "id": uuid.UUID(row["id"]),
                        "current_spec": row["current_spec"],
                        "current_version": row["current_version"],
                    }
            return None
        raise NotImplementedError(f"fake fetchrow: {sql_norm[:120]}")

    async def fetchval(self, sql: str, *args):
        sql_norm = " ".join(sql.split())
        if "gen_random_uuid" in sql_norm:
            return str(uuid.uuid4())
        # Slice 2e: ui_surface_event INSERT now uses RETURNING id so
        # the row id can be threaded into a paired chat_message insert
        # in the same transaction (atomicity rule). Same payload-record
        # logic as the .execute() variant.
        if (
            "INSERT INTO public.ui_surface_event" in sql_norm
            and "RETURNING id" in sql_norm
        ):
            sid, run_id, version, kind, payload_json, emitted_by = args
            new_event_id = str(uuid.uuid4())
            self.pool.events.append(
                {
                    "id": new_event_id,
                    "surface_id": sid,
                    "run_id": run_id,
                    "version": version,
                    "kind": kind,
                    "payload": json.loads(payload_json),
                    "emitted_by": emitted_by,
                }
            )
            return new_event_id
        raise NotImplementedError(f"fake fetchval: {sql_norm[:120]}")

    async def execute(self, sql: str, *args):
        sql_norm = " ".join(sql.split())
        if "INSERT INTO public.ui_surface " in sql_norm and "ui_surface_event" not in sql_norm:
            sid, user_id, goal_id, product, spec_json, version = args
            self.pool.surfaces[sid] = {
                "id": sid,
                "user_id": user_id,
                "goal_id": goal_id,
                "product": product,
                "current_spec": json.loads(spec_json),
                "current_version": version,
            }
            return "INSERT 0 1"
        if re.search(r"UPDATE\s+public\.ui_surface\b", sql_norm):
            sid, spec_json, version = args
            row = self.pool.surfaces[sid]
            row["current_spec"] = json.loads(spec_json)
            row["current_version"] = version
            return "UPDATE 1"
        if "INSERT INTO public.ui_surface_event" in sql_norm:
            sid, run_id, version, kind, payload_json, emitted_by = args
            self.pool.events.append(
                {
                    "surface_id": sid,
                    "run_id": run_id,
                    "version": version,
                    "kind": kind,
                    "payload": json.loads(payload_json),
                    "emitted_by": emitted_by,
                }
            )
            return "INSERT 0 1"
        raise NotImplementedError(f"fake execute: {sql_norm[:120]}")


@pytest.fixture
def fake_pool(monkeypatch):
    pool = _FakePool()

    async def _get_pool():
        return pool

    # The UISurface module imports ``get_pool`` at module-load time, so
    # patch the *bound symbol* there (not the source module).
    monkeypatch.setattr(system_ui, "get_pool", _get_pool)
    return pool


# ── Helpers for crafting valid specs ─────────────────────────────────────────


def _good_spec(*, surface_id: str = "s-1", version: int = 1) -> dict:
    return {
        "id": surface_id,
        "version": version,
        "components": {
            "c-root": {
                "type": "Section",
                "props": {"title": "Root", "children": ["c-h"]},
            },
            "c-h": {"type": "Heading", "props": {"text": "Hello", "level": 1}},
        },
        "root": "c-root",
        "data": {},
    }


# ── Tests ────────────────────────────────────────────────────────────────────


@pytest.fixture
def ids():
    return {"user_id": str(uuid.uuid4()), "goal_id": str(uuid.uuid4())}


async def test_get_or_create_new_persists_starter_and_initial_event(fake_pool, ids):
    surface = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="career-ops",
        starter=_good_spec(),
    )
    assert surface.current_version == 1
    assert surface.current_spec["root"] == "c-root"
    assert surface.current_spec["id"] == surface.id  # spec.id == row pk
    # One row in surfaces, one initial event with kind='replace'.
    assert len(fake_pool.surfaces) == 1
    assert len(fake_pool.events) == 1
    assert fake_pool.events[0]["kind"] == "replace"
    assert fake_pool.events[0]["version"] == 1


async def test_get_or_create_existing_returns_same_row(fake_pool, ids):
    s1 = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="career-ops",
        starter=_good_spec(),
    )
    s2 = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="career-ops",
        starter=None,  # would only be used on first creation
    )
    assert s1.id == s2.id
    assert s2.current_version == 1
    # Still only one event (the create event from s1) — second call read-only.
    assert len(fake_pool.events) == 1


async def test_get_or_create_without_starter_uses_minimal_empty_spec(fake_pool, ids):
    surface = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="career-ops",
        starter=None,
    )
    spec = surface.current_spec
    assert spec["components"]["c-root"]["type"] == "Empty"
    assert spec["root"] == "c-root"


async def test_replace_bumps_version_and_logs_replace_event(fake_pool, ids):
    surface = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="career-ops",
        starter=_good_spec(),
    )
    new_spec = _good_spec()
    new_spec["components"]["c-h"]["props"]["text"] = "Updated"
    v = await surface.replace(run_id=str(uuid.uuid4()), spec=new_spec)
    assert v == 2
    assert surface.current_version == 2
    assert surface.current_spec["components"]["c-h"]["props"]["text"] == "Updated"
    last_event = fake_pool.events[-1]
    assert last_event["kind"] == "replace"
    assert last_event["version"] == 2
    # payload of a replace is the full spec
    assert last_event["payload"]["components"]["c-h"]["props"]["text"] == "Updated"


async def test_patch_applies_rfc6902_and_logs_patch_event(fake_pool, ids):
    surface = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="career-ops",
        starter=_good_spec(),
    )
    ops = [
        {
            "op": "replace",
            "path": "/components/c-h/props/text",
            "value": "Patched",
        }
    ]
    v = await surface.patch(run_id=str(uuid.uuid4()), ops=ops)
    assert v == 2
    assert surface.current_spec["components"]["c-h"]["props"]["text"] == "Patched"
    last_event = fake_pool.events[-1]
    assert last_event["kind"] == "patch"
    # payload of a patch is the op list, not the full spec
    assert last_event["payload"] == {"ops": ops}


async def test_set_data_replaces_data_section_only(fake_pool, ids):
    surface = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="career-ops",
        starter=_good_spec(),
    )
    v = await surface.set_data(
        run_id=str(uuid.uuid4()),
        data={"matches": 7, "pdfs": 3},
    )
    assert v == 2
    assert surface.current_spec["data"] == {"matches": 7, "pdfs": 3}
    # Components untouched.
    assert surface.current_spec["root"] == "c-root"
    last_event = fake_pool.events[-1]
    assert last_event["kind"] == "set_data"
    assert last_event["payload"] == {"data": {"matches": 7, "pdfs": 3}}


async def test_invalid_spec_replace_raises_and_does_not_write(fake_pool, ids):
    surface = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="career-ops",
        starter=_good_spec(),
    )
    pre_event_count = len(fake_pool.events)
    pre_version = surface.current_version

    bad_spec = _good_spec()
    bad_spec["components"]["c-bogus"] = {"type": "NotARealType", "props": {}}
    bad_spec["components"]["c-root"]["props"]["children"].append("c-bogus")
    with pytest.raises(SpecValidationError):
        await surface.replace(run_id=None, spec=bad_spec)

    # No DB write happened — version + event log unchanged.
    assert surface.current_version == pre_version
    assert len(fake_pool.events) == pre_event_count


async def test_invalid_starter_in_get_or_create_rejects(fake_pool, ids):
    bad_starter = _good_spec()
    bad_starter["components"]["c-root"]["props"]["children"].append("c-ghost")
    with pytest.raises(SpecValidationError):
        await UISurface.get_or_create(
            user_id=ids["user_id"],
            goal_id=ids["goal_id"],
            product="career-ops",
            starter=bad_starter,
        )
    # No row should have been persisted.
    assert fake_pool.surfaces == {}
    assert fake_pool.events == []


async def test_patch_with_malformed_ops_raises_validation_error(fake_pool, ids):
    surface = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="career-ops",
        starter=_good_spec(),
    )
    pre_count = len(fake_pool.events)
    bad_ops = [{"op": "replace", "path": "/components/c-DOES-NOT-EXIST/x", "value": 1}]
    with pytest.raises(SpecValidationError):
        await surface.patch(run_id=None, ops=bad_ops)
    assert len(fake_pool.events) == pre_count


async def test_snapshot_rule_upgrades_patch_to_replace_at_interval(fake_pool, ids):
    """19 patches + a 20th land on version % SNAPSHOT_INTERVAL == 0 (=20).
    The 20th must be persisted as kind='replace' — caller never knows."""
    surface = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="career-ops",
        starter=_good_spec(),
    )
    assert surface.current_version == 1

    # Series of small patches that flip the heading text. Each bumps version by 1.
    for i in range(SNAPSHOT_INTERVAL - 1):
        ops = [
            {
                "op": "replace",
                "path": "/components/c-h/props/text",
                "value": f"step-{i}",
            }
        ]
        v = await surface.patch(run_id=None, ops=ops)
        assert v == i + 2  # versions 2..20 — wait, i+2 from 0..18 = 2..20

    # After SNAPSHOT_INTERVAL - 1 patches starting at v1 we are at v=20.
    assert surface.current_version == SNAPSHOT_INTERVAL

    # The 19th patch (version 20) must be persisted as a 'replace' event.
    snapshot_event = fake_pool.events[-1]
    assert snapshot_event["version"] == SNAPSHOT_INTERVAL
    assert snapshot_event["kind"] == "replace", (
        f"snapshot rule did not fire: event at version {SNAPSHOT_INTERVAL} "
        f"was kind={snapshot_event['kind']}, expected 'replace'."
    )
    # Payload of a snapshot 'replace' is the full spec (not an ops list).
    assert snapshot_event["payload"]["root"] == "c-root"
    assert "ops" not in snapshot_event["payload"]


async def test_run_id_propagates_to_event_row(fake_pool, ids):
    surface = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="career-ops",
        starter=_good_spec(),
    )
    rid = str(uuid.uuid4())
    await surface.set_data(run_id=rid, data={"k": 1})
    assert fake_pool.events[-1]["run_id"] == rid
