"""
Tests for SEO Auditor skill UI surface emissions — Phase 2 Slice 2f.

The skills call into ``UISurface`` to push KPI updates, append findings
Cards, and finalise the dashboard with an Action button + chat ack.
This file exercises the emission helpers directly, asserting:

  * site_crawl `_emit_crawl_complete` adds a Status pill + KPI snapshot
    + chat ack — atomically.
  * site_crawl `_maybe_patch_out_max_pages_form` removes the HITL
    Form on resume.
  * on_page_audit `_ensure_findings_section` materialises the Findings
    Section idempotently.
  * on_page_audit `_emit_findings` appends Cards (one per finding) +
    refreshes KPI counts; respects the inline-cards cap.
  * action_plan_compile `_emit_action_plan_complete` adds the
    Download-PDF Action button + chat ack on first emit; subsequent
    emits are set_data-only (idempotent).

The fake-pool harness mirrors `tests/test_system_ui.py`: it tracks
`ui_surface` rows + `ui_surface_event` rows in memory and supports
the chat_message INSERT path so chat_message_kwargs round-trips.
"""

from __future__ import annotations

import json
import re
import uuid
from contextlib import asynccontextmanager
from typing import Any

import pytest

from system import chat as system_chat
from system import ui as system_ui
from system.ui import UISurface

from products.seo_auditor.skills.action_plan_compile.skill import (
    Action,
    _ACTION_PLAN_DOWNLOAD_ID,
    _emit_action_plan_complete,
)
from products.seo_auditor.skills.on_page_audit.skill import (
    _FINDINGS_SECTION_ID,
    _emit_findings,
    _ensure_findings_section,
)
from products.seo_auditor.skills.site_crawl.skill import (
    _FORM_MAX_PAGES_ID,
    _MAX_PAGES_FORM_PROMPT,
    _STATUS_CRAWL_DONE_ID,
    _emit_crawl_complete,
    _emit_max_pages_form,
    _maybe_patch_out_max_pages_form,
)


# ── Fake pool / connection (same shape as tests/test_system_ui.py) ───────────


class _FakePool:
    def __init__(self) -> None:
        self.surfaces: dict[str, dict[str, Any]] = {}
        self.events: list[dict[str, Any]] = []
        self.chat_messages: list[dict[str, Any]] = []

    def acquire(self):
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
        if "INSERT INTO public.chat_message" in sql_norm:
            (
                _id,
                thread_id,
                role,
                content,
                tool_call_json,
                surface_event_id,
                run_id,
            ) = args
            self.pool.chat_messages.append(
                {
                    "id": _id,
                    "thread_id": thread_id,
                    "role": role,
                    "content": content,
                    "tool_call": (
                        json.loads(tool_call_json) if tool_call_json else None
                    ),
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

    monkeypatch.setattr(system_ui, "get_pool", _get_pool)
    monkeypatch.setattr(system_chat, "get_pool", _get_pool)
    return pool


# ── Helpers ──────────────────────────────────────────────────────────────────


def _starter_spec() -> dict[str, Any]:
    """Inline copy of products/seo_auditor/ui_starter.json (5 components +
    root). The real loader is exercised in
    test_seo_auditor_starter_spec.py — this test focuses on emissions."""
    return {
        "id": "starter",
        "version": 1,
        "components": {
            "a-root": {
                "type": "Section",
                "props": {
                    "title": "SEO Audit",
                    "children": [
                        "a-heading",
                        "a-kpi-pages",
                        "a-kpi-findings",
                        "a-kpi-high",
                        "a-empty",
                    ],
                },
            },
            "a-heading": {
                "type": "Heading",
                "props": {"text": "SEO Audit", "level": 1},
            },
            "a-kpi-pages": {
                "type": "KPI",
                "props": {"label": "Pages crawled", "value": 0},
            },
            "a-kpi-findings": {
                "type": "KPI",
                "props": {"label": "Findings detected", "value": 0},
            },
            "a-kpi-high": {
                "type": "KPI",
                "props": {"label": "High-severity", "value": 0},
            },
            "a-empty": {
                "type": "Empty",
                "props": {
                    "title": "Awaiting input",
                    "body": "Type a URL in the chat to begin.",
                },
            },
        },
        "root": "a-root",
        "data": {},
    }


@pytest.fixture
def ids() -> dict[str, str]:
    return {
        "user_id": str(uuid.uuid4()),
        "goal_id": str(uuid.uuid4()),
        "thread_id": str(uuid.uuid4()),
        "run_id": str(uuid.uuid4()),
    }


async def _make_surface(fake_pool, ids) -> UISurface:
    return await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="seo-auditor",
        starter=_starter_spec(),
    )


# ── site_crawl emissions ─────────────────────────────────────────────────────


async def test_emit_crawl_complete_adds_status_pill_and_chat_ack(
    fake_pool, ids
):
    surface = await _make_surface(fake_pool, ids)
    await _emit_crawl_complete(
        surface=surface,
        run_id=ids["run_id"],
        thread_id=ids["thread_id"],
        pages_crawled=5,
        max_pages=10,
        start_url="https://example.com",
    )
    spec = surface.current_spec
    # Status pill present + linked under root.
    assert _STATUS_CRAWL_DONE_ID in spec["components"]
    assert spec["components"][_STATUS_CRAWL_DONE_ID]["type"] == "Status"
    assert (
        spec["components"][_STATUS_CRAWL_DONE_ID]["props"]["kind"]
        == "success"
    )
    assert _STATUS_CRAWL_DONE_ID in spec["components"]["a-root"]["props"]["children"]
    # KPI data refreshed.
    assert spec["data"]["pages_crawled"] == 5
    assert spec["data"]["max_pages"] == 10
    # Chat ack landed in the same write — atomicity.
    assert len(fake_pool.chat_messages) == 1
    msg = fake_pool.chat_messages[0]
    assert msg["thread_id"] == ids["thread_id"]
    assert "5 pages" in (msg["content"] or "")
    # Patch event paired to chat by surface_event_id.
    last_evt = fake_pool.events[-1]
    assert msg["surface_event_id"] == last_evt["id"]


async def test_emit_crawl_complete_idempotent_on_redispatch(fake_pool, ids):
    """If the Status pill already exists, the emit should NOT double-add
    — it should just refresh KPIs (one set_data event)."""
    surface = await _make_surface(fake_pool, ids)
    # First emit: lands the status pill.
    await _emit_crawl_complete(
        surface=surface,
        run_id=ids["run_id"],
        thread_id=None,
        pages_crawled=3,
        max_pages=10,
        start_url="https://example.com",
    )
    events_after_first = len(fake_pool.events)
    children_after_first = len(
        surface.current_spec["components"]["a-root"]["props"]["children"]
    )

    # Second emit: status pill already there.
    await _emit_crawl_complete(
        surface=surface,
        run_id=ids["run_id"],
        thread_id=None,
        pages_crawled=7,
        max_pages=10,
        start_url="https://example.com",
    )
    # Children unchanged — no second status pill ref.
    children_after_second = len(
        surface.current_spec["components"]["a-root"]["props"]["children"]
    )
    assert children_after_second == children_after_first
    # One additional event (the set_data refresh).
    assert len(fake_pool.events) == events_after_first + 1
    last = fake_pool.events[-1]
    assert last["kind"] == "set_data"
    assert last["payload"]["data"]["pages_crawled"] == 7


async def test_maybe_patch_out_max_pages_form_removes_when_present(
    fake_pool, ids
):
    surface = await _make_surface(fake_pool, ids)
    # Inject a pre-existing Form via patch (mimicking the HITL state
    # left over from the prior turn).
    form_schema = {
        "type": "object",
        "properties": {"max_pages": {"type": "integer", "enum": [5, 25, 100]}},
    }
    await surface.patch(
        run_id=ids["run_id"],
        ops=[
            {
                "op": "add",
                "path": f"/components/{_FORM_MAX_PAGES_ID}",
                "value": {
                    "type": "Form",
                    "props": {
                        "schema": form_schema,
                        "submit": {
                            "kind": "agent_message",
                            "prompt": "max-pages-update",
                        },
                    },
                },
            },
            {
                "op": "add",
                "path": "/components/a-root/props/children/-",
                "value": _FORM_MAX_PAGES_ID,
            },
        ],
    )
    assert _FORM_MAX_PAGES_ID in surface.current_spec["components"]

    await _maybe_patch_out_max_pages_form(surface, run_id=ids["run_id"])
    assert _FORM_MAX_PAGES_ID not in surface.current_spec["components"]
    assert (
        _FORM_MAX_PAGES_ID
        not in surface.current_spec["components"]["a-root"]["props"]["children"]
    )


async def test_maybe_patch_out_max_pages_form_noop_when_absent(
    fake_pool, ids
):
    surface = await _make_surface(fake_pool, ids)
    events_before = len(fake_pool.events)
    await _maybe_patch_out_max_pages_form(surface, run_id=ids["run_id"])
    # No new events when there's no form to remove.
    assert len(fake_pool.events) == events_before


async def test_maybe_patch_out_max_pages_form_clears_data_awaiting(
    fake_pool, ids
):
    """Even without the Form component (e.g. cleanup ran on a slightly
    later spec), `data.awaiting` must be cleared so the telemetry +
    renderer don't keep showing the prior HITL state."""
    surface = await _make_surface(fake_pool, ids)
    # Stamp data.awaiting WITHOUT the Form component (mimicking a
    # cleanup that needs to run after a server-side state-only save).
    await surface.set_data(
        run_id=ids["run_id"],
        data={"awaiting": "max_pages", "start_url": "https://example.com"},
    )
    await _maybe_patch_out_max_pages_form(surface, run_id=ids["run_id"])
    # data.awaiting should now be gone.
    assert "awaiting" not in surface.current_spec["data"]
    # start_url preserved (the HITL form emit stamped it; we don't
    # want to wipe context that subsequent skills may need).
    assert surface.current_spec["data"]["start_url"] == "https://example.com"


# ── HITL emit (Slice 2f / commit 3) ──────────────────────────────────────────


async def test_emit_max_pages_form_creates_form_and_chat_question(
    fake_pool, ids
):
    """First-time HITL emit must:
      - materialise the surface (using load_starter under the hood)
      - patch a Form component referencing the max_pages JSON Schema
      - patch the form id into root.children
      - stamp data.start_url + data.awaiting='max_pages' so the chat
        route can recover context on submit
      - pair an "ask the user" chat message in the same tx
    """
    start_url = "https://example.com"
    await _emit_max_pages_form(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        thread_id=ids["thread_id"],
        run_id=ids["run_id"],
        start_url=start_url,
    )
    # Re-load the surface so we're asserting persisted state, not the
    # in-memory copy of any helper.
    surface = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="seo-auditor",
        starter=None,
    )
    spec = surface.current_spec
    assert _FORM_MAX_PAGES_ID in spec["components"]
    form = spec["components"][_FORM_MAX_PAGES_ID]
    assert form["type"] == "Form"
    # Form schema picks 5 / 25 / 100 (the architect plan's enum).
    schema = form["props"]["schema"]
    assert schema["properties"]["max_pages"]["enum"] == [5, 25, 100]
    assert schema["required"] == ["max_pages"]
    # ActionRef is agent_message with the recognized prompt prefix.
    submit = form["props"]["submit"]
    assert submit["kind"] == "agent_message"
    assert submit["prompt"] == _MAX_PAGES_FORM_PROMPT
    # Form is referenced under root.children so the renderer walks it.
    root_children = spec["components"]["a-root"]["props"]["children"]
    assert _FORM_MAX_PAGES_ID in root_children
    # Surface data carries start_url so the chat route can resume.
    assert spec["data"]["start_url"] == start_url
    assert spec["data"]["awaiting"] == "max_pages"
    # Chat message paired atomically.
    assert len(fake_pool.chat_messages) == 1
    msg = fake_pool.chat_messages[0]
    assert msg["thread_id"] == ids["thread_id"]
    assert "How many pages" in (msg["content"] or "")
    # surface_event_id links chat to spec patch.
    last_evt = fake_pool.events[-1]
    assert msg["surface_event_id"] == last_evt["id"]


async def test_emit_max_pages_form_idempotent_when_form_already_exists(
    fake_pool, ids
):
    """If the route fires a duplicate dispatch (network retry, etc.),
    a second _emit_max_pages_form must not double-add the Form. We do
    re-emit the chat ack so the user sees the question again."""
    start_url = "https://example.com"
    await _emit_max_pages_form(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        thread_id=ids["thread_id"],
        run_id=ids["run_id"],
        start_url=start_url,
    )
    chat_count_before = len(fake_pool.chat_messages)
    children_count_before = len(
        # Read from the persisted surface row (not the in-memory copy
        # held by the helper, since the helper exits after one call).
        list(fake_pool.surfaces.values())[0]["current_spec"]["components"][
            "a-root"
        ]["props"]["children"]
    )
    # Second emit.
    await _emit_max_pages_form(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        thread_id=ids["thread_id"],
        run_id=ids["run_id"],
        start_url=start_url,
    )
    surface = list(fake_pool.surfaces.values())[0]
    children_count_after = len(
        surface["current_spec"]["components"]["a-root"]["props"]["children"]
    )
    assert children_count_after == children_count_before  # no double-add
    # One additional chat message (re-prompt).
    assert len(fake_pool.chat_messages) == chat_count_before + 1


# ── on_page_audit emissions ──────────────────────────────────────────────────


async def test_ensure_findings_section_idempotent(fake_pool, ids):
    surface = await _make_surface(fake_pool, ids)
    await _ensure_findings_section(surface, run_id=ids["run_id"])
    spec1 = surface.current_spec
    assert _FINDINGS_SECTION_ID in spec1["components"]
    assert spec1["components"][_FINDINGS_SECTION_ID]["type"] == "Section"
    events_after_first = len(fake_pool.events)
    # Second call — must not double-add (which would fail the
    # validator anyway because of duplicate child refs).
    await _ensure_findings_section(surface, run_id=ids["run_id"])
    assert len(fake_pool.events) == events_after_first


async def test_emit_findings_appends_card_per_finding_with_status_pill(
    fake_pool, ids
):
    surface = await _make_surface(fake_pool, ids)
    await _ensure_findings_section(surface, run_id=ids["run_id"])
    findings = [
        {
            "id": str(uuid.uuid4()),
            "severity": "high",
            "category": "title",
            "finding": "Title is too long",
            "recommendation": "Shorten to under 60 characters.",
            "page_url": "https://example.com/about",
        },
        {
            "id": str(uuid.uuid4()),
            "severity": "medium",
            "category": "meta_description",
            "finding": "Meta description missing",
            "recommendation": "Add a 140-160 char description.",
            "page_url": "https://example.com/",
        },
    ]
    await _emit_findings(
        surface=surface,
        run_id=ids["run_id"],
        findings=findings,
        findings_total=2,
        pages_analyzed=1,
    )
    spec = surface.current_spec
    section_children = spec["components"][_FINDINGS_SECTION_ID]["props"][
        "children"
    ]
    assert len(section_children) == 2
    # Each card has Heading + Status + Markdown body refs.
    for cid in section_children:
        card = spec["components"][cid]
        assert card["type"] == "Card"
        body = card["props"]["body"]
        assert len(body) == 3
        kinds = [spec["components"][bid]["type"] for bid in body]
        assert kinds == ["Heading", "Status", "Markdown"]
    # Severity 'high' maps to Status kind 'error'; 'medium' -> 'warning'.
    high_card = spec["components"][section_children[0]]
    high_status = spec["components"][high_card["props"]["body"][1]]
    assert high_status["props"]["kind"] == "error"
    medium_card = spec["components"][section_children[1]]
    medium_status = spec["components"][medium_card["props"]["body"][1]]
    assert medium_status["props"]["kind"] == "warning"
    # KPI data refreshed.
    assert spec["data"]["findings_count"] == 2
    assert spec["data"]["pages_analyzed"] == 1
    assert spec["data"]["high_severity_delta"] == 1  # one 'high'


async def test_emit_findings_caps_inline_cards_but_kpi_keeps_climbing(
    fake_pool, ids, monkeypatch
):
    """Catalog cap: ≤25 components total. The starter ships 6; ensure
    section adds 2; per-finding card adds 4 components (head/status/
    body/card). So 4 inline cards = 8+8 = 16 component additions, fits.
    Setting the cap to 2 makes it easy to assert the spillover behaviour.
    """
    monkeypatch.setattr(
        "products.seo_auditor.skills.on_page_audit.skill._MAX_INLINE_FINDING_CARDS",
        2,
    )
    surface = await _make_surface(fake_pool, ids)
    await _ensure_findings_section(surface, run_id=ids["run_id"])
    findings = [
        {
            "id": str(uuid.uuid4()),
            "severity": "low",
            "category": "title",
            "finding": f"Issue {i}",
            "recommendation": "Fix it.",
            "page_url": "https://example.com/",
        }
        for i in range(5)
    ]
    await _emit_findings(
        surface=surface,
        run_id=ids["run_id"],
        findings=findings,
        findings_total=5,
        pages_analyzed=1,
    )
    spec = surface.current_spec
    # Only 2 cards rendered (the cap).
    section_children = spec["components"][_FINDINGS_SECTION_ID]["props"][
        "children"
    ]
    assert len(section_children) == 2
    # KPI count nonetheless reflects the full 5.
    assert spec["data"]["findings_count"] == 5


# ── action_plan_compile emissions ────────────────────────────────────────────


async def test_emit_action_plan_complete_adds_action_button_and_ack(
    fake_pool, ids
):
    # Pre-create the surface so _emit_action_plan_complete's
    # get_or_create finds it (happens when site_crawl already ran).
    await _make_surface(fake_pool, ids)
    audit_id = str(uuid.uuid4())
    actions = [
        Action(
            priority=1,
            timeframe="week-1",
            action="Add meta descriptions to all pages",
            expected_impact="Improve CTR from search results",
            effort_estimate="small",
            related_finding_ids=[],
        ),
        Action(
            priority=2,
            timeframe="week-1",
            action="Compress hero images",
            expected_impact="Faster LCP",
            effort_estimate="medium",
            related_finding_ids=[],
        ),
    ]
    await _emit_action_plan_complete(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        thread_id=ids["thread_id"],
        run_id=ids["run_id"],
        audit_id=audit_id,
        actions=actions,
        summary="Two-week plan to lift on-page SEO by 30%.",
    )
    # Re-load surface state (helper goes through get_or_create itself).
    surface = await UISurface.get_or_create(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        product="seo-auditor",
        starter=None,
    )
    spec = surface.current_spec
    assert _ACTION_PLAN_DOWNLOAD_ID in spec["components"]
    action_comp = spec["components"][_ACTION_PLAN_DOWNLOAD_ID]
    assert action_comp["type"] == "Action"
    assert action_comp["props"]["kind"] == "primary"
    on_click = action_comp["props"]["onClick"]
    assert on_click["kind"] == "tool"
    assert on_click["name"] == "download_action_plan_pdf"
    assert on_click["args"]["audit_id"] == audit_id
    # data.action_plan populated.
    assert len(spec["data"]["action_plan"]) == 2
    assert spec["data"]["audit_complete"] is True
    assert spec["data"]["audit_id"] == audit_id
    # Atomic chat ack.
    assert len(fake_pool.chat_messages) == 1
    msg = fake_pool.chat_messages[0]
    assert msg["thread_id"] == ids["thread_id"]
    assert "Audit complete" in (msg["content"] or "")
    assert "Action plan ready" in (msg["content"] or "")


async def test_emit_action_plan_complete_redispatch_skips_action_add(
    fake_pool, ids
):
    """Second emit (re-dispatch) should set_data only — Action button
    already there."""
    await _make_surface(fake_pool, ids)
    audit_id = str(uuid.uuid4())
    actions = [
        Action(
            priority=1,
            timeframe="week-1",
            action="X",
            expected_impact="Y",
            effort_estimate="small",
            related_finding_ids=[],
        )
    ]
    # First emit.
    await _emit_action_plan_complete(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        thread_id=None,
        run_id=ids["run_id"],
        audit_id=audit_id,
        actions=actions,
        summary="First.",
    )
    events_after_first = len(fake_pool.events)
    # Second emit.
    await _emit_action_plan_complete(
        user_id=ids["user_id"],
        goal_id=ids["goal_id"],
        thread_id=None,
        run_id=ids["run_id"],
        audit_id=audit_id,
        actions=actions,
        summary="Second.",
    )
    # Exactly one new event (the set_data refresh).
    assert len(fake_pool.events) == events_after_first + 1
    assert fake_pool.events[-1]["kind"] == "set_data"
