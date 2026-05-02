"""
system/ui_tools.py — agent-callable tool surface for UISurface.

Phase 2 Slice 2c. Three tools — exactly the architect plan §2c surface,
no more — that the agent calls to mutate the dynamic UI:

    ui_replace(spec)        -> int  # full new spec
    ui_patch(ops)           -> int  # RFC-6902 op list
    ui_set_data(data)       -> int  # data-section update

This module is intentionally a *surface*, not a wiring layer:

  * ``UI_TOOL_DEFINITIONS`` — list of OpenAI/LiteLLM-shaped tool dicts
    (``{type:"function", function:{name, description, parameters}}``).
    Slice 2d / 2e will pass these to the LiteLLM proxy and the
    executor graph respectively. No wiring inside this slice — system/
    callers can already exercise the dispatcher via the smoke test.

  * ``dispatch_ui_tool(name, args, *, user_id, goal_id, run_id, product,
    starter=None)`` — single async entry-point that resolves the
    UISurface (get_or_create-ing on first call) and forwards to the
    matching method. Returns the new monotonic version int. Validation
    failures from system.ui propagate as SpecValidationError; callers
    should map that to a tool-call error so the agent retries with a
    corrected payload.

Why a thin module rather than reaching directly into UISurface — the
agent's tool dispatch happens far from where (user_id, goal_id, run_id,
product) are bound. Centralising the resolution here means slice 2d/2e
have one symbol to import and we never duplicate "look up the surface,
call the right method, surface validation errors" logic.
"""

from __future__ import annotations

from typing import Any

import structlog

from system.component_schema import SpecValidationError
from system.ui import UISurface

__all__ = [
    "UI_TOOL_DEFINITIONS",
    "UI_TOOL_NAMES",
    "UnknownUIToolError",
    "dispatch_ui_tool",
]

logger = structlog.get_logger(__name__)


UI_TOOL_NAMES: tuple[str, ...] = ("ui_replace", "ui_patch", "ui_set_data")


class UnknownUIToolError(LookupError):
    """Raised when ``dispatch_ui_tool`` is called with a name not in UI_TOOL_NAMES.

    Distinct from SpecValidationError — this is a programmer error
    (tool wiring), not an agent-payload error.
    """


# ── Tool definitions (OpenAI/LiteLLM shape) ──────────────────────────────────
# Only the JSON Schema for arg-shape lives here — full per-component
# validation runs on the spec inside system.ui.UISurface via
# component_schema.validate_spec. The proxy-side tool-call shape is
# kept light so the agent isn't constrained twice.

UI_TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "ui_replace",
            "description": (
                "Replace the entire UI surface spec for the current run's "
                "(user_id, goal_id). Use sparingly — for incremental "
                "updates prefer ui_patch. The spec must conform to the "
                "12-component catalog (Section, Heading, Markdown, KPI, "
                "Table, Chart, Card, Form, Action, Status, Image, Empty). "
                "Caps: ≤25 components, ≤5 charts, ≤100 rows per Table. "
                "Returns the new monotonic version int."
            ),
            "parameters": {
                "type": "object",
                "additionalProperties": False,
                "required": ["spec"],
                "properties": {
                    "spec": {
                        "type": "object",
                        "description": (
                            "Full surface spec. Must include "
                            "{id, version, components, root, data}. "
                            "id and version are auto-managed by the engine; "
                            "the agent's values are overwritten."
                        ),
                    }
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "ui_patch",
            "description": (
                "Apply an RFC-6902 patch (list of {op, path, value} ops) "
                "to the current UI surface. Use for incremental updates "
                "instead of resending the full spec. The resulting spec "
                "must still pass catalog validation. Returns the new "
                "monotonic version int. Every 20th event is internally "
                "snapshotted as a replace — the engine handles this; the "
                "caller does not."
            ),
            "parameters": {
                "type": "object",
                "additionalProperties": False,
                "required": ["ops"],
                "properties": {
                    "ops": {
                        "type": "array",
                        "description": (
                            "List of RFC-6902 op dicts: "
                            "{op:'add'|'remove'|'replace'|'move'|'copy'|'test', "
                            "path:'/components/c-id/...', value:<any>}."
                        ),
                        "items": {"type": "object"},
                        "maxItems": 50,
                    }
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "ui_set_data",
            "description": (
                "Replace the spec's `data` section without touching "
                "components. Hot path for cron refreshers and end-of-run "
                "data updates. Returns the new monotonic version int."
            ),
            "parameters": {
                "type": "object",
                "additionalProperties": False,
                "required": ["data"],
                "properties": {
                    "data": {
                        "type": "object",
                        "description": (
                            "New value for the data section. The previous "
                            "data is replaced entirely (not merged); fetch "
                            "current_spec.data and re-emit if you need merge "
                            "semantics."
                        ),
                    }
                },
            },
        },
    },
]


# ── Dispatcher ───────────────────────────────────────────────────────────────


async def dispatch_ui_tool(
    name: str,
    args: dict[str, Any],
    *,
    user_id: str,
    goal_id: str,
    run_id: str | None,
    product: str,
    starter: dict[str, Any] | None = None,
) -> int:
    """Route an agent tool call to the matching UISurface method.

    Resolves (or creates) the surface for (user_id, goal_id) and forwards
    to UISurface.replace / patch / set_data. Returns the new monotonic
    version int.

    Raises:
        UnknownUIToolError: ``name`` is not a registered tool name.
        SpecValidationError: the resulting spec failed catalog validation
            (caller should surface as a tool-call error so the agent
            retries with a corrected payload).
        TypeError: ``args`` is missing the required key for the tool.
    """
    if name not in UI_TOOL_NAMES:
        raise UnknownUIToolError(
            f"unknown UI tool {name!r}; registered tools are {UI_TOOL_NAMES}"
        )

    surface = await UISurface.get_or_create(
        user_id=user_id,
        goal_id=goal_id,
        product=product,
        starter=starter,
    )

    if name == "ui_replace":
        if "spec" not in args:
            raise TypeError("ui_replace requires 'spec' arg")
        return await surface.replace(run_id=run_id, spec=args["spec"])
    if name == "ui_patch":
        if "ops" not in args:
            raise TypeError("ui_patch requires 'ops' arg")
        return await surface.patch(run_id=run_id, ops=args["ops"])
    if name == "ui_set_data":
        if "data" not in args:
            raise TypeError("ui_set_data requires 'data' arg")
        return await surface.set_data(run_id=run_id, data=args["data"])

    # Defensive — unreachable given the membership check above.
    raise UnknownUIToolError(f"unknown UI tool {name!r}")  # pragma: no cover


# Re-export so callers have one import surface for the validation error.
__all__ += ["SpecValidationError"]
