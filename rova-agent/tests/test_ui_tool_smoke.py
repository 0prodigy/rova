"""
Smoke tests for system.ui_tools — the agent-callable tool surface.

The dispatcher's job is small (resolve surface, route to method) so the
smoke focuses on:

- All three registered tools (ui_replace / ui_patch / ui_set_data)
  route to the matching UISurface method with run_id, args propagated.
- The (user_id, goal_id, product) scope passed in is what UISurface sees
  on get_or_create — the row write is correctly scoped.
- Unknown tool name raises UnknownUIToolError.
- Missing required arg raises TypeError.
- SpecValidationError from UISurface propagates verbatim — agents
  surface this back as a tool-call error to retry.

Like test_system_ui.py, this stubs UISurface.get_or_create so no real
asyncpg pool is required. The two-user RLS isolation test in
test_rls_isolation.py is the live-DB scope check; that gate ran green
at end of Slice 2b.
"""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from system import ui_tools as system_ui_tools
from system.component_schema import SpecValidationError
from system.ui_tools import (
    UI_TOOL_DEFINITIONS,
    UI_TOOL_NAMES,
    UnknownUIToolError,
    dispatch_ui_tool,
)

# ── Fake UISurface (records calls + scope) ───────────────────────────────────


class _FakeSurface:
    """In-memory surrogate for UISurface; records every call so the smoke
    can assert (a) routing, (b) scope, (c) propagation of run_id + args."""

    last: _FakeSurface | None = None  # for cross-test introspection

    def __init__(self, *, user_id: str, goal_id: str, product: str) -> None:
        self.user_id = user_id
        self.goal_id = goal_id
        self.product = product
        self.id = str(uuid.uuid4())
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self._version = 1
        _FakeSurface.last = self

    @classmethod
    async def get_or_create(
        cls,
        *,
        user_id: str,
        goal_id: str,
        product: str,
        starter: dict[str, Any] | None = None,
    ) -> _FakeSurface:
        return cls(user_id=user_id, goal_id=goal_id, product=product)

    async def replace(self, *, run_id, spec):
        self.calls.append(("replace", {"run_id": run_id, "spec": spec}))
        self._version += 1
        return self._version

    async def patch(self, *, run_id, ops):
        self.calls.append(("patch", {"run_id": run_id, "ops": ops}))
        self._version += 1
        return self._version

    async def set_data(self, *, run_id, data):
        self.calls.append(("set_data", {"run_id": run_id, "data": data}))
        self._version += 1
        return self._version


@pytest.fixture
def fake_surface(monkeypatch):
    """Patch the symbol the dispatcher imported, not the source module.

    ``system.ui_tools`` did ``from system.ui import UISurface`` at import
    time, so the bound name lives on system.ui_tools.UISurface.
    """
    monkeypatch.setattr(system_ui_tools, "UISurface", _FakeSurface)
    _FakeSurface.last = None
    yield
    _FakeSurface.last = None


@pytest.fixture
def scope():
    return {
        "user_id": str(uuid.uuid4()),
        "goal_id": str(uuid.uuid4()),
        "run_id": str(uuid.uuid4()),
        "product": "career-ops",
    }


# ── Definitions surface ──────────────────────────────────────────────────────


def test_tool_definitions_match_registered_names():
    """The OpenAI/LiteLLM-shaped definitions list mirrors UI_TOOL_NAMES.
    A drift between these two breaks the agent's tool-call wiring."""
    def_names = tuple(d["function"]["name"] for d in UI_TOOL_DEFINITIONS)
    assert def_names == UI_TOOL_NAMES
    # Each definition has the OpenAI-tool-call shape.
    for d in UI_TOOL_DEFINITIONS:
        assert d["type"] == "function"
        assert "parameters" in d["function"]
        params = d["function"]["parameters"]
        assert params["type"] == "object"
        assert params.get("additionalProperties") is False


# ── Dispatch routing ─────────────────────────────────────────────────────────


async def test_dispatch_ui_replace_routes_to_replace_with_scope(fake_surface, scope):
    spec = {"id": "x", "version": 1, "components": {}, "root": "x", "data": {}}
    v = await dispatch_ui_tool(
        "ui_replace",
        {"spec": spec},
        **scope,
    )
    assert v == 2  # _FakeSurface starts at 1, replace bumps to 2
    s = _FakeSurface.last
    assert s is not None
    # Scope is propagated to UISurface.get_or_create -> __init__.
    assert s.user_id == scope["user_id"]
    assert s.goal_id == scope["goal_id"]
    assert s.product == scope["product"]
    # The replace call carries run_id + spec.
    assert s.calls == [("replace", {"run_id": scope["run_id"], "spec": spec})]


async def test_dispatch_ui_patch_routes_to_patch_with_ops(fake_surface, scope):
    ops = [{"op": "replace", "path": "/data/x", "value": 1}]
    v = await dispatch_ui_tool(
        "ui_patch",
        {"ops": ops},
        **scope,
    )
    assert v == 2
    s = _FakeSurface.last
    assert s.calls == [("patch", {"run_id": scope["run_id"], "ops": ops})]


async def test_dispatch_ui_set_data_routes_to_set_data(fake_surface, scope):
    data = {"matches": 7, "pdfs": 3}
    v = await dispatch_ui_tool(
        "ui_set_data",
        {"data": data},
        **scope,
    )
    assert v == 2
    s = _FakeSurface.last
    assert s.calls == [("set_data", {"run_id": scope["run_id"], "data": data})]


# ── Error handling ───────────────────────────────────────────────────────────


async def test_dispatch_unknown_tool_raises(fake_surface, scope):
    with pytest.raises(UnknownUIToolError):
        await dispatch_ui_tool("ui_obliterate", {}, **scope)


async def test_dispatch_missing_required_arg_raises(fake_surface, scope):
    with pytest.raises(TypeError):
        await dispatch_ui_tool("ui_replace", {}, **scope)
    with pytest.raises(TypeError):
        await dispatch_ui_tool("ui_patch", {}, **scope)
    with pytest.raises(TypeError):
        await dispatch_ui_tool("ui_set_data", {}, **scope)


async def test_dispatch_propagates_validation_error_from_surface(monkeypatch, scope):
    """When UISurface raises SpecValidationError, the dispatcher must surface
    it verbatim — agents map this to a tool-call error and retry."""

    class _RaisingSurface(_FakeSurface):
        async def replace(self, *, run_id, spec):
            raise SpecValidationError("synthetic validation failure")

    monkeypatch.setattr(system_ui_tools, "UISurface", _RaisingSurface)
    with pytest.raises(SpecValidationError, match="synthetic"):
        await dispatch_ui_tool(
            "ui_replace",
            {"spec": {"anything": "here"}},
            **scope,
        )
