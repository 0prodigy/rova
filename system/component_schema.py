"""
system/component_schema.py — 12-component catalog v1 + spec validator.

Phase 2 Slice 2c. The agent emits a UI spec via `system.ui.UISurface`;
this module is the single source of truth for what the spec is allowed
to contain. Two halves:

1. ``COMPONENT_CATALOG_SCHEMA`` — JSON Schema (Draft 2020-12) describing
   the full spec envelope plus a per-type props schema for the 12
   components (Section, Heading, Markdown, KPI, Table, Chart, Card,
   Form, Action, Status, Image, Empty). Hard caps that JSON Schema can
   express live here (max 25 components total, max 100 rows on a Table).

2. ``validate_spec(spec)`` — calls ``jsonschema.validate(spec, ...)`` and
   then walks the spec for the rules JSON Schema cannot enforce:

       * ``root`` references an id present in ``components``.
       * Every ``children: [id]`` reference resolves to an id in
         ``components``. Same for ``Card.body``.
       * ``Form.submit`` and ``Action.onClick`` ``ActionRef`` shape.
       * ≤5 Chart components total (by-type cap; JSON Schema can cap
         total components but not by type).

Both halves run on every UISurface mutation (replace/patch/set_data).
The agent cannot ship a spec that fails either gate — Slice 2d's
renderer is downstream and trusts this contract.

Spec envelope (also encoded by COMPONENT_CATALOG_SCHEMA):

    {
      "id": "<surface uuid as string>",
      "version": <int>,
      "components": {
        "<component-id>": {
          "type": "Section" | "Heading" | ... ,
          "props": { ...type-specific... },
          "children": [<component-id>, ...]   # Section only
        },
        ...
      },
      "root": "<component-id>",
      "data": { ... arbitrary product data ... }
    }

The flat-list-with-id-refs shape (vs nested tree) was ratified in the
Phase 2 architect plan §2c: LLMs edit flat structures more reliably,
RFC-6902 patches address by id not path string, and ``data`` is
addressable separately so cron refreshes data without an LLM call.
"""

from __future__ import annotations

from typing import Any

import jsonschema
from jsonschema import Draft202012Validator

__all__ = [
    "COMPONENT_TYPES",
    "COMPONENT_CATALOG_SCHEMA",
    "MAX_COMPONENTS",
    "MAX_CHARTS",
    "MAX_TABLE_ROWS",
    "SpecValidationError",
    "validate_spec",
]

# ── Caps ─────────────────────────────────────────────────────────────────────
# Architect plan §2c: originally ≤25 components, ≤5 charts, ≤100 rows per Table.
# Slice 2f follow-up (orchestrator smoke 2026-05-02): raised MAX_COMPONENTS
# from 25 → 100 after a 5-finding SEO audit emitted 9 base + 5×4 = 29 > 25
# components. These caps are agent-output sanity bounds (prevent runaway
# generation), not security guardrails; raising keeps a real bound while
# fitting realistic SEO/CareerOps payloads. Charts/Table-rows caps unchanged.

MAX_COMPONENTS: int = 100
MAX_CHARTS: int = 5
MAX_TABLE_ROWS: int = 100


# ── 12 component types ───────────────────────────────────────────────────────

COMPONENT_TYPES: tuple[str, ...] = (
    "Section",
    "Heading",
    "Markdown",
    "KPI",
    "Table",
    "Chart",
    "Card",
    "Form",
    "Action",
    "Status",
    "Image",
    "Empty",
)


# ── ActionRef sub-schemas ────────────────────────────────────────────────────
# Used by Form.submit, Action.onClick, Empty.action.

_ACTION_REF_SCHEMA: dict[str, Any] = {
    "oneOf": [
        {
            "type": "object",
            "additionalProperties": False,
            "required": ["kind", "prompt"],
            "properties": {
                "kind": {"const": "agent_message"},
                "prompt": {"type": "string", "minLength": 1, "maxLength": 4000},
            },
        },
        {
            "type": "object",
            "additionalProperties": False,
            "required": ["kind", "name"],
            "properties": {
                "kind": {"const": "tool"},
                "name": {"type": "string", "minLength": 1, "maxLength": 200},
                "args": {"type": "object"},
            },
        },
    ]
}


# ── Per-type props sub-schemas (12 entries) ──────────────────────────────────
# `additionalProperties: false` everywhere so the agent cannot smuggle in
# unknown keys — the renderer cannot defend against fields it didn't expect.

_COMPONENT_REF: dict[str, Any] = {"type": "string", "minLength": 1, "maxLength": 100}

_PROPS_BY_TYPE: dict[str, dict[str, Any]] = {
    "Section": {
        "type": "object",
        "additionalProperties": False,
        "required": ["children"],
        "properties": {
            "title": {"type": "string", "maxLength": 200},
            "children": {
                "type": "array",
                "items": _COMPONENT_REF,
                "maxItems": MAX_COMPONENTS,  # bounded by total cap anyway
            },
        },
    },
    "Heading": {
        "type": "object",
        "additionalProperties": False,
        "required": ["text", "level"],
        "properties": {
            "text": {"type": "string", "minLength": 1, "maxLength": 200},
            "level": {"type": "integer", "enum": [1, 2, 3]},
        },
    },
    "Markdown": {
        "type": "object",
        "additionalProperties": False,
        "required": ["text"],
        "properties": {
            "text": {"type": "string", "maxLength": 20000},
        },
    },
    "KPI": {
        "type": "object",
        "additionalProperties": False,
        "required": ["label", "value"],
        "properties": {
            "label": {"type": "string", "minLength": 1, "maxLength": 200},
            "value": {"type": ["string", "number"]},
            "delta": {"type": ["string", "number"]},
            "deltaDirection": {"type": "string", "enum": ["up", "down", "flat"]},
            "sparkline": {
                "type": "array",
                "items": {"type": "number"},
                "maxItems": 50,
            },
        },
    },
    "Table": {
        "type": "object",
        "additionalProperties": False,
        "required": ["columns", "rows"],
        "properties": {
            "columns": {
                "type": "array",
                "minItems": 1,
                "maxItems": 20,
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["key", "label"],
                    "properties": {
                        "key": {"type": "string", "minLength": 1, "maxLength": 100},
                        "label": {"type": "string", "minLength": 1, "maxLength": 200},
                        "type": {
                            "type": "string",
                            "enum": ["string", "number", "boolean", "date", "url", "status"],
                        },
                    },
                },
            },
            "rows": {
                "type": "array",
                "items": {"type": "object"},
                "maxItems": MAX_TABLE_ROWS,
            },
            "pagination": {
                "type": "object",
                "additionalProperties": False,
                "properties": {
                    "pageSize": {"type": "integer", "minimum": 1, "maximum": MAX_TABLE_ROWS},
                    "page": {"type": "integer", "minimum": 1},
                },
            },
        },
    },
    "Chart": {
        "type": "object",
        "additionalProperties": False,
        "required": ["kind", "series"],
        "properties": {
            "kind": {"type": "string", "enum": ["line", "bar", "area", "pie"]},
            "series": {
                "type": "array",
                "minItems": 1,
                "maxItems": 10,
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["name", "data"],
                    "properties": {
                        "name": {"type": "string", "minLength": 1, "maxLength": 200},
                        "data": {
                            "type": "array",
                            "items": {"type": ["number", "object"]},
                            "maxItems": 200,
                        },
                    },
                },
            },
            "xAxis": {"type": "object"},
            "yAxis": {"type": "object"},
        },
    },
    "Card": {
        "type": "object",
        "additionalProperties": False,
        "required": ["body"],
        "properties": {
            "title": {"type": "string", "maxLength": 200},
            "body": {
                "type": "array",
                "items": _COMPONENT_REF,
                "maxItems": MAX_COMPONENTS,
            },
        },
    },
    "Form": {
        "type": "object",
        "additionalProperties": False,
        "required": ["schema", "submit"],
        "properties": {
            "schema": {"type": "object"},
            "uiSchema": {"type": "object"},
            "submit": _ACTION_REF_SCHEMA,
        },
    },
    "Action": {
        "type": "object",
        "additionalProperties": False,
        "required": ["label", "kind", "onClick"],
        "properties": {
            "label": {"type": "string", "minLength": 1, "maxLength": 200},
            "kind": {"type": "string", "enum": ["primary", "secondary", "danger"]},
            "onClick": _ACTION_REF_SCHEMA,
        },
    },
    "Status": {
        "type": "object",
        "additionalProperties": False,
        "required": ["label", "kind"],
        "properties": {
            "label": {"type": "string", "minLength": 1, "maxLength": 200},
            "kind": {
                "type": "string",
                "enum": ["success", "warning", "error", "info", "pending"],
            },
        },
    },
    "Image": {
        "type": "object",
        "additionalProperties": False,
        "required": ["src", "alt"],
        "properties": {
            "src": {"type": "string", "minLength": 1, "maxLength": 2000},
            "alt": {"type": "string", "maxLength": 500},
            "width": {"type": "integer", "minimum": 1, "maximum": 4000},
            "height": {"type": "integer", "minimum": 1, "maximum": 4000},
        },
    },
    "Empty": {
        "type": "object",
        "additionalProperties": False,
        "required": ["title"],
        "properties": {
            "title": {"type": "string", "minLength": 1, "maxLength": 200},
            "body": {"type": "string", "maxLength": 2000},
            "action": _ACTION_REF_SCHEMA,
        },
    },
}


# ── Component schema (one-of by type tag) ────────────────────────────────────
# A component object is { type, props } where props' shape depends on type.
# Encoded as a oneOf over 12 type-discriminated branches so jsonschema
# returns the most specific error path.

_COMPONENT_BRANCHES: list[dict[str, Any]] = [
    {
        "type": "object",
        "additionalProperties": False,
        "required": ["type", "props"],
        "properties": {
            "type": {"const": ctype},
            "props": _PROPS_BY_TYPE[ctype],
        },
    }
    for ctype in COMPONENT_TYPES
]


# ── Top-level spec envelope ──────────────────────────────────────────────────

COMPONENT_CATALOG_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "Rova UI Surface Spec v1",
    "type": "object",
    "additionalProperties": False,
    "required": ["id", "version", "components", "root", "data"],
    "properties": {
        "id": {"type": "string", "minLength": 1, "maxLength": 100},
        "version": {"type": "integer", "minimum": 1},
        "components": {
            "type": "object",
            "minProperties": 1,
            "maxProperties": MAX_COMPONENTS,
            "additionalProperties": {"oneOf": _COMPONENT_BRANCHES},
            # NOTE: jsonschema cannot constrain id (key) format easily; the
            # validator below double-checks every component id is a non-empty
            # string ≤100 chars.
        },
        "root": _COMPONENT_REF,
        "data": {"type": "object"},
    },
}


# Pre-compile the validator once — re-validating per emission is the hot
# path and Draft202012Validator amortises the schema parse cost.
_VALIDATOR = Draft202012Validator(COMPONENT_CATALOG_SCHEMA)


# ── Public API ───────────────────────────────────────────────────────────────


class SpecValidationError(ValueError):
    """Raised when a UI spec fails schema validation or integrity rules.

    The agent receives this as a tool-call error and can retry with a
    corrected spec. The renderer never sees an invalid spec because
    every UISurface mutation runs through ``validate_spec`` before
    persisting.
    """


def validate_spec(spec: Any) -> None:
    """Validate a UI spec against the 12-component catalog + integrity rules.

    Raises ``SpecValidationError`` on the first failure. Returns None on
    success. Intentionally fail-fast — the agent retries on any error,
    so collecting all errors would be wasted work.
    """
    if not isinstance(spec, dict):
        raise SpecValidationError(
            f"spec must be a dict; got {type(spec).__name__}"
        )

    # 1. JSON Schema validation (envelope + per-component shape).
    try:
        _VALIDATOR.validate(spec)
    except jsonschema.ValidationError as exc:
        # Build a path like "components.c-form.props.label" for diag.
        path = ".".join(str(p) for p in exc.absolute_path)
        raise SpecValidationError(
            f"spec failed schema validation at {path or '<root>'}: {exc.message}"
        ) from exc

    components: dict[str, dict[str, Any]] = spec["components"]
    root: str = spec["root"]

    # 2. Component-id sanity (keys can't be enforced by jsonschema's
    #    additionalProperties branch alone).
    for cid in components:
        if not isinstance(cid, str) or not cid or len(cid) > 100:
            raise SpecValidationError(
                f"component id {cid!r} must be a non-empty string ≤100 chars"
            )

    # 3. root must reference an existing component.
    if root not in components:
        raise SpecValidationError(
            f"root id {root!r} not present in components (have: "
            f"{sorted(components.keys())})"
        )

    # 4. Every children/body id ref must resolve.
    for cid, comp in components.items():
        ctype = comp["type"]
        props = comp["props"]
        if ctype == "Section":
            refs = props.get("children", [])
            field = "children"
        elif ctype == "Card":
            refs = props.get("body", [])
            field = "body"
        else:
            continue
        for ref in refs:
            if ref not in components:
                raise SpecValidationError(
                    f"component {cid!r} {field}[] references unknown id "
                    f"{ref!r}; components are {sorted(components.keys())}"
                )

    # 5. By-type cap: ≤5 Chart components.
    chart_count = sum(1 for c in components.values() if c["type"] == "Chart")
    if chart_count > MAX_CHARTS:
        raise SpecValidationError(
            f"spec has {chart_count} Chart components; max is {MAX_CHARTS}"
        )
