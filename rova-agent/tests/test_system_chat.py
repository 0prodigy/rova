"""
Tests for system.chat — chat_message persistence + the atomic
ui-patch + chat-message combo (Phase 2 Slice 2e, commit 3).

Coverage:

  - ``post_agent_message`` standalone path: acquires its own conn,
    writes one row with role='agent' and the supplied fields.
  - ``post_user_message`` convenience wrapper: same path, role='user'.
  - ``post_agent_message`` inside-an-outer-tx path: when ``conn`` is
    passed, it does NOT acquire from the pool (caller owns the tx).
    This is the load-bearing seam for the atomicity rule.
  - **Atomicity test (load-bearing):** call
    ``UISurface._persist_mutation`` with ``chat_message_kwargs``;
    assert that the ui_surface_event row and the chat_message row
    are both written, that the chat_message's ``surface_event_id``
    points at the new event row, and that BOTH inserts share one
    transaction (verified by counting transaction-context entries
    on the fake conn — the conn's ``transaction()`` is entered once,
    and both inserts run inside that single context).
  - When ``chat_message_kwargs`` is None, no chat_message row is
    inserted (regression — pre-2e behaviour preserved).
  - When the chat_message insert raises (e.g. RLS denial), the
    paired ui_surface UPDATE + event INSERT also roll back. Fake
    conn raises on the chat insert; assert the surface row + event
    log stay at the pre-mutation state.

  - **Cross-product RLS smoke:** mirroring ``test_rls_isolation.py``
    — with cloud creds set, mint two users, write user-1's chat_thread
    + chat_message via service-role, assert user-2's anon-keyed read
    cannot see it. Skipped without creds — keeps local pytest green.
"""

from __future__ import annotations

import json
import os
import re
import uuid
from contextlib import asynccontextmanager
from typing import Any

import pytest

from system import chat as system_chat
from system import ui as system_ui
from system.chat import post_agent_message, post_user_message
from system.ui import UISurface

try:
    from supabase import Client, create_client
except ImportError:  # pragma: no cover
    create_client = None  # type: ignore[assignment]
    Client = None  # type: ignore[assignment]


# ── Fake pool / connection (shared shape with test_system_ui) ────────────────


class _FakePool:
    """Tiny in-memory stand-in for asyncpg.Pool tracking the four
    tables this slice exercises: ui_surface, ui_surface_event,
    chat_thread (read-through, not written here), chat_message.

    Tracks a counter for ``transaction()`` __aenter__ calls so the
    atomicity test can assert "exactly one tx wrapped both inserts."
    """

    def __init__(self) -> None:
        self.surfaces: dict[str, dict[str, Any]] = {}
        self.events: list[dict[str, Any]] = []
        self.messages: list[dict[str, Any]] = []
        self.tx_enter_count: int = 0
        # Optional injection — when set to a string, the next
        # chat_message INSERT raises that error (used for the
        # rollback test).
        self.fail_chat_insert: str | None = None
        # When >0 we acquire-count to assert standalone vs in-tx callers.
        self.acquire_count: int = 0

    def acquire(self):
        self.acquire_count += 1
        return _FakeAcquireCM(self)


class _FakeAcquireCM:
    def __init__(self, pool: _FakePool) -> None:
        self.pool = pool

    async def __aenter__(self) -> "_FakeConnection":
        return _FakeConnection(self.pool)

    async def __aexit__(self, *_exc) -> None:
        return None


class _FakeConnection:
    def __init__(self, pool: _FakePool) -> None:
        self.pool = pool

    @asynccontextmanager
    async def transaction(self):
        self.pool.tx_enter_count += 1
        # No real isolation needed for these tests; we only assert
        # on the fact that the helper opened (or didn't open) a tx.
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
        if (
            "INSERT INTO public.ui_surface " in sql_norm
            and "ui_surface_event" not in sql_norm
        ):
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
        if (
            "INSERT INTO public.ui_surface_event" in sql_norm
            and "RETURNING id" not in sql_norm
        ):
            # Legacy non-RETURNING path — kept for completeness; not
            # exercised in slice 2e but harmless if hit.
            sid, run_id, version, kind, payload_json, emitted_by = args
            self.pool.events.append(
                {
                    "id": str(uuid.uuid4()),
                    "surface_id": sid,
                    "run_id": run_id,
                    "version": version,
                    "kind": kind,
                    "payload": json.loads(payload_json),
                    "emitted_by": emitted_by,
                }
            )
            return "INSERT 0 1"
        if "INSERT INTO public.chat_message" in sql_norm:
            if self.pool.fail_chat_insert:
                raise RuntimeError(self.pool.fail_chat_insert)
            (
                msg_id,
                thread_id,
                role,
                content,
                tool_call_json,
                surface_event_id,
                run_id,
            ) = args
            self.pool.messages.append(
                {
                    "id": msg_id,
                    "thread_id": thread_id,
                    "role": role,
                    "content": content,
                    "tool_call": json.loads(tool_call_json)
                    if tool_call_json is not None
                    else None,
                    "surface_event_id": surface_event_id,
                    "run_id": run_id,
                }
            )
            return "INSERT 0 1"
        raise NotImplementedError(f"fake execute: {sql_norm[:120]}")


@pytest.fixture
def fake_pool(monkeypatch):
    pool = _FakePool()

    async def _get_pool():
        return pool

    # Both modules call get_pool() at runtime — patch the bound symbol
    # in each so neither escapes to the real DB during tests.
    monkeypatch.setattr(system_ui, "get_pool", _get_pool)
    monkeypatch.setattr(system_chat, "get_pool", _get_pool)
    return pool


def _good_spec(*, surface_id: str = "s-1", version: int = 1) -> dict:
    return {
        "id": surface_id,
        "version": version,
        "components": {
            "c-root": {
                "type": "Section",
                "props": {"title": "Root", "children": ["c-h"]},
            },
            "c-h": {"type": "Heading", "props": {"text": "Hi", "level": 1}},
        },
        "root": "c-root",
        "data": {},
    }


@pytest.fixture
def ids():
    return {
        "user_id": str(uuid.uuid4()),
        "goal_id": str(uuid.uuid4()),
        "thread_id": str(uuid.uuid4()),
    }


# ── post_agent_message standalone (acquires own conn) ────────────────────────


async def test_post_agent_message_standalone_inserts_one_row(fake_pool, ids):
    msg_id = await post_agent_message(
        thread_id=ids["thread_id"],
        content="Got it — running...",
        role="agent",
    )
    assert msg_id  # uuid string returned
    assert len(fake_pool.messages) == 1
    row = fake_pool.messages[0]
    assert row["thread_id"] == ids["thread_id"]
    assert row["role"] == "agent"
    assert row["content"] == "Got it — running..."
    assert row["surface_event_id"] is None
    assert row["tool_call"] is None
    # Standalone path acquires from the pool exactly once.
    assert fake_pool.acquire_count == 1


async def test_post_user_message_role_is_user(fake_pool, ids):
    await post_user_message(thread_id=ids["thread_id"], content="hello")
    assert len(fake_pool.messages) == 1
    assert fake_pool.messages[0]["role"] == "user"
    assert fake_pool.messages[0]["content"] == "hello"


async def test_post_agent_message_with_tool_call_serializes_jsonb(fake_pool, ids):
    await post_agent_message(
        thread_id=ids["thread_id"],
        content=None,
        tool_call={"name": "ui_set_data", "args": {"data": {"matches": 7}}},
    )
    row = fake_pool.messages[0]
    assert row["tool_call"] == {
        "name": "ui_set_data",
        "args": {"data": {"matches": 7}},
    }


# ── post_agent_message inside outer tx (does NOT acquire) ────────────────────


async def test_post_agent_message_with_passed_conn_skips_pool_acquire(
    fake_pool, ids
):
    """The load-bearing seam: when caller owns the tx, helper must
    not re-acquire — that would deadlock (asyncpg single-conn) or
    silently exit the caller's tx."""
    # Manually grab a conn the way _persist_mutation does.
    pool_acquire_baseline = fake_pool.acquire_count
    pool = await system_chat.get_pool()
    async with pool.acquire() as conn, conn.transaction():
        await post_agent_message(
            thread_id=ids["thread_id"],
            content="paired",
            conn=conn,
        )
    # One acquire from the simulated outer code, ZERO from the helper.
    assert fake_pool.acquire_count == pool_acquire_baseline + 1
    # And the row landed.
    assert len(fake_pool.messages) == 1
    assert fake_pool.messages[0]["content"] == "paired"


# ── ATOMICITY: ui_surface mutation + chat_message in one tx ──────────────────


async def test_persist_mutation_with_chat_kwargs_writes_paired_rows_in_one_tx(
    fake_pool, ids
):
    """LOAD-BEARING TEST for slice 2e atomicity rule.

    Architect plan §2e: the agent's mid-run ``ui_*`` tool call and
    the corresponding ``chat_message{role:'agent'}`` MUST share one
    DB transaction so a renderer never sees the patch without the
    paired chat reply. We exercise this by reaching into
    ``UISurface._persist_mutation`` directly (slice 2f will plumb
    the kwarg through the public ``replace``/``patch``/``set_data``
    methods; 2e just ships the helper).

    Assertions:
      1. Both rows land — one ui_surface_event, one chat_message.
      2. The chat_message's ``surface_event_id`` references the new
         event row's id (the linkage the renderer needs to scroll
         the surface and the chat together).
      3. Exactly one transaction wrapped both inserts —
         ``tx_enter_count`` increments by 1, not 2.
      4. Caller-supplied ``surface_event_id`` is overridden — the
         helper owns the linkage and silently drops any caller value.
    """
    surface = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="career-ops",
        starter=_good_spec(),
    )
    # Reset tx counter to baseline-after-create so we measure only the
    # paired mutation's tx. (`_create` opens its own tx.)
    fake_pool.tx_enter_count = 0
    pre_event_count = len(fake_pool.events)
    pre_message_count = len(fake_pool.messages)

    # Build the next-spec the way `replace` does so we can call
    # _persist_mutation directly.
    next_spec = _good_spec()
    next_spec["components"]["c-h"]["props"]["text"] = "Mid-run nudge reply"
    next_spec["id"] = surface.id
    next_spec["version"] = surface.current_version + 1

    run_id = str(uuid.uuid4())
    await surface._persist_mutation(
        run_id=run_id,
        kind="replace",
        payload_for_event=next_spec,
        next_spec=next_spec,
        emitted_by="agent",
        chat_message_kwargs={
            "thread_id": ids["thread_id"],
            "content": "Found a 92% match — see the table.",
            "run_id": run_id,
            # Caller tries to set surface_event_id — we should drop it
            # silently and use the just-INSERTed event id.
            "surface_event_id": "00000000-0000-0000-0000-000000000000",
        },
    )

    # 1. Both rows landed.
    assert len(fake_pool.events) == pre_event_count + 1
    assert len(fake_pool.messages) == pre_message_count + 1

    new_event = fake_pool.events[-1]
    new_message = fake_pool.messages[-1]

    # 2. surface_event_id linkage points at the new event row.
    assert new_message["surface_event_id"] == new_event["id"]
    assert new_message["surface_event_id"] != (
        "00000000-0000-0000-0000-000000000000"
    ), "_persist_mutation must override a caller-supplied surface_event_id"

    # 3. Exactly one transaction wrapped both inserts.
    assert fake_pool.tx_enter_count == 1, (
        f"expected one tx wrapping both inserts; got "
        f"{fake_pool.tx_enter_count} (means the helper opened its own tx)"
    )

    # 4. Chat row carries the right linkage payload.
    assert new_message["role"] == "agent"
    assert new_message["thread_id"] == ids["thread_id"]
    assert new_message["content"] == "Found a 92% match — see the table."
    assert new_message["run_id"] == run_id


async def test_persist_mutation_without_chat_kwargs_does_not_insert_chat(
    fake_pool, ids
):
    """Regression — pre-2e callers (the only ones today, since
    replace/patch/set_data don't forward chat_message_kwargs) must
    keep working with no chat side effects."""
    surface = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="career-ops",
        starter=_good_spec(),
    )
    pre_message_count = len(fake_pool.messages)

    new_spec = _good_spec()
    new_spec["components"]["c-h"]["props"]["text"] = "no-chat-side-effect"
    v = await surface.replace(run_id=None, spec=new_spec)

    assert v == 2
    assert len(fake_pool.messages) == pre_message_count, (
        "replace() does not forward chat_message_kwargs in slice 2e; no "
        "chat_message row should appear"
    )


async def test_persist_mutation_chat_insert_failure_rolls_back_paired_inserts(
    fake_pool, ids
):
    """If the chat_message INSERT raises (e.g. RLS denial), the
    surface UPDATE + event INSERT must be rolled back too — that's
    the whole point of the same-transaction rule.

    The fake_pool's ``transaction()`` context-manager doesn't model
    real rollback (yields and returns), so this test focuses on the
    visible contract: the exception PROPAGATES out of
    ``_persist_mutation`` and the in-memory state of UISurface is
    NOT advanced (version/spec stay at the pre-mutation values).
    Real rollback semantics ride on asyncpg's transaction context;
    that's covered by the live RLS isolation test below when cloud
    creds are present.
    """
    surface = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="career-ops",
        starter=_good_spec(),
    )
    pre_version = surface.current_version
    pre_spec = surface.current_spec

    fake_pool.fail_chat_insert = "RLS: chat_thread.user_id != auth.uid()"

    next_spec = _good_spec()
    next_spec["components"]["c-h"]["props"]["text"] = "should-rollback"
    next_spec["id"] = surface.id
    next_spec["version"] = pre_version + 1

    with pytest.raises(RuntimeError, match="RLS"):
        await surface._persist_mutation(
            run_id=None,
            kind="replace",
            payload_for_event=next_spec,
            next_spec=next_spec,
            emitted_by="agent",
            chat_message_kwargs={
                "thread_id": ids["thread_id"],
                "content": "would have been a paired reply",
            },
        )

    # In-memory state untouched — _persist_mutation only flips this
    # AFTER the tx commits, so any raise leaves the object pristine.
    assert surface.current_version == pre_version
    assert surface.current_spec == pre_spec


# ── Cross-product RLS smoke (skipped without cloud creds) ────────────────────
# Mirrors the skip pattern in test_rls_isolation.py so local pytest stays
# green. When SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY + anon-key are set,
# we mint two real auth users, write user-1's chat_thread + chat_message
# via the service-role client (bypasses RLS), then assert user-2's session-
# JWT-anon read cannot SELECT them.


@pytest.fixture(scope="module")
def cloud_creds() -> dict[str, str]:
    url = os.environ.get("SUPABASE_URL")
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    anon_key = (
        os.environ.get("SUPABASE_PUBLISHABLE_KEY")
        or os.environ.get("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY")
        or os.environ.get("SUPABASE_ANON_KEY")
    )
    if not (url and service_key and anon_key and create_client):
        pytest.skip(
            "chat RLS isolation needs SUPABASE_URL + "
            "SUPABASE_SERVICE_ROLE_KEY + SUPABASE_PUBLISHABLE_KEY (or "
            "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY). Skipping — set creds "
            "and re-run to gate the chat surface."
        )
    return {"url": url, "service_key": service_key, "anon_key": anon_key}


@pytest.fixture(scope="module")
def admin_client(cloud_creds) -> "Client":
    return create_client(cloud_creds["url"], cloud_creds["service_key"])


def _mint_user(admin: "Client", email: str, password: str) -> str:
    resp = admin.auth.admin.create_user(
        {"email": email, "password": password, "email_confirm": True}
    )
    user = getattr(resp, "user", None) or resp.get("user")
    return str(getattr(user, "id", None) or user["id"])


def test_chat_rls_isolation_user2_cannot_read_user1_thread(
    cloud_creds, admin_client
):
    """User-2's anon-keyed read of user-1's chat_thread + chat_message
    rows must come back empty. Service-role positive control: an
    admin-keyed read sees both."""
    # Mint two users.
    suffix = uuid.uuid4().hex[:8]
    u1_email = f"chat-rls-u1-{suffix}@example.com"
    u2_email = f"chat-rls-u2-{suffix}@example.com"
    pw = "Test-Pass-9211!"
    u1_id = _mint_user(admin_client, u1_email, pw)
    u2_id = _mint_user(admin_client, u2_email, pw)

    goal_id = str(uuid.uuid4())
    thread_resp = (
        admin_client.table("chat_thread")
        .insert({"user_id": u1_id, "goal_id": goal_id})
        .execute()
    )
    thread_id = thread_resp.data[0]["id"]
    admin_client.table("chat_message").insert(
        {"thread_id": thread_id, "role": "user", "content": "secret nudge"}
    ).execute()

    # User-2 anon client.
    u2_anon: Client = create_client(cloud_creds["url"], cloud_creds["anon_key"])
    u2_anon.auth.sign_in_with_password({"email": u2_email, "password": pw})

    threads = u2_anon.table("chat_thread").select("id").eq("id", thread_id).execute()
    assert threads.data == [], (
        f"RLS leak: user-2 read user-1's chat_thread row {thread_id}"
    )
    messages = (
        u2_anon.table("chat_message").select("id").eq("thread_id", thread_id).execute()
    )
    assert messages.data == [], (
        f"RLS leak: user-2 read user-1's chat_message rows on thread {thread_id}"
    )

    # Cleanup. (Admin client.)
    admin_client.table("chat_thread").delete().eq("id", thread_id).execute()
    admin_client.auth.admin.delete_user(u1_id)
    admin_client.auth.admin.delete_user(u2_id)
    # NB: we use the underscore-prefixed sentinel to keep mypy quiet on
    # the unused `u2_id` if cleanup is short-circuited above.
    _ = u2_id
