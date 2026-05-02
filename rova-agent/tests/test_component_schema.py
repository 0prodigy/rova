"""
Tests for system.component_schema — the 12-component JSON Schema validator
that gates every UISurface emission (Phase 2 Slice 2c).

Coverage:
- Valid simple spec accepts.
- Invalid component type rejects.
- Exceeded caps reject (≤25 components, ≤5 charts, ≤100 rows/Table).
- Missing `root` ref rejects.
- Unknown component-id ref rejects (Section.children, Card.body).
- Each of the 12 component types accepts a minimal valid props shape.
- ActionRef oneOf — both `agent_message` and `tool` shapes accept.
- additionalProperties=false bites unknown fields.
"""

from __future__ import annotations

import pytest
from system.component_schema import (
    COMPONENT_TYPES,
    MAX_CHARTS,
    MAX_COMPONENTS,
    MAX_TABLE_ROWS,
    SpecValidationError,
    validate_spec,
)

# ── Helpers ──────────────────────────────────────────────────────────────────


def _spec_with(components: dict, *, root: str = "c-root", data: dict | None = None) -> dict:
    return {
        "id": "surface-test",
        "version": 1,
        "components": components,
        "root": root,
        "data": data or {},
    }


def _root_section(children: list[str]) -> dict:
    return {"type": "Section", "props": {"title": "Root", "children": children}}


# ── Happy paths ──────────────────────────────────────────────────────────────


def test_valid_simple_spec_accepts():
    spec = _spec_with(
        {
            "c-root": _root_section(["c-h"]),
            "c-h": {"type": "Heading", "props": {"text": "Hello", "level": 1}},
        }
    )
    validate_spec(spec)  # no raise


def test_each_component_type_minimal_props_accepts():
    """Every one of the 12 component types must accept a minimal valid shape.
    Catches a regression in any per-type props sub-schema."""
    minimal = {
        "Section": {"children": []},
        "Heading": {"text": "h", "level": 1},
        "Markdown": {"text": "**hi**"},
        "KPI": {"label": "Jobs", "value": 7},
        "Table": {"columns": [{"key": "k", "label": "K"}], "rows": []},
        "Chart": {
            "kind": "line",
            "series": [{"name": "s", "data": [1, 2, 3]}],
        },
        "Card": {"body": []},
        "Form": {
            "schema": {"type": "object"},
            "submit": {"kind": "agent_message", "prompt": "go"},
        },
        "Action": {
            "label": "Re-run",
            "kind": "primary",
            "onClick": {"kind": "tool", "name": "rerun", "args": {}},
        },
        "Status": {"label": "OK", "kind": "success"},
        "Image": {"src": "https://x/y.png", "alt": "alt"},
        "Empty": {"title": "Nothing yet"},
    }
    assert set(minimal.keys()) == set(COMPONENT_TYPES), (
        "test mapping out of sync with COMPONENT_TYPES"
    )
    # Wrap each in a spec rooted at a Section that includes it.
    for ctype, props in minimal.items():
        cid = f"c-{ctype.lower()}"
        components: dict = {
            "c-root": _root_section([cid]),
            cid: {"type": ctype, "props": props},
        }
        spec = _spec_with(components)
        validate_spec(spec)


def test_action_ref_both_shapes_accept():
    """ActionRef oneOf — agent_message and tool branches both valid."""
    spec_msg = _spec_with(
        {
            "c-root": _root_section(["a"]),
            "a": {
                "type": "Action",
                "props": {
                    "label": "X",
                    "kind": "secondary",
                    "onClick": {"kind": "agent_message", "prompt": "do x"},
                },
            },
        }
    )
    validate_spec(spec_msg)

    spec_tool = _spec_with(
        {
            "c-root": _root_section(["a"]),
            "a": {
                "type": "Action",
                "props": {
                    "label": "X",
                    "kind": "danger",
                    "onClick": {"kind": "tool", "name": "x", "args": {"y": 1}},
                },
            },
        }
    )
    validate_spec(spec_tool)


# ── Negative paths ───────────────────────────────────────────────────────────


def test_invalid_component_type_rejects():
    spec = _spec_with(
        {
            "c-root": _root_section(["c"]),
            "c": {"type": "Carousel", "props": {}},  # not in catalog
        }
    )
    with pytest.raises(SpecValidationError):
        validate_spec(spec)


def test_exceeds_total_components_cap_rejects():
    components = {
        "c-root": _root_section([f"c-{i}" for i in range(MAX_COMPONENTS)]),
    }
    for i in range(MAX_COMPONENTS):
        components[f"c-{i}"] = {"type": "Heading", "props": {"text": "h", "level": 1}}
    # Now we have MAX_COMPONENTS + 1 = 26 components total — fails.
    spec = _spec_with(components)
    with pytest.raises(SpecValidationError):
        validate_spec(spec)


def test_exceeds_charts_cap_rejects():
    """≤5 Chart components total. JSON Schema cannot enforce by-type — Python does."""
    chart_props = {"kind": "line", "series": [{"name": "s", "data": [1]}]}
    components: dict = {
        "c-root": _root_section([f"chart-{i}" for i in range(MAX_CHARTS + 1)]),
    }
    for i in range(MAX_CHARTS + 1):
        components[f"chart-{i}"] = {"type": "Chart", "props": chart_props}
    spec = _spec_with(components)
    with pytest.raises(SpecValidationError, match="Chart"):
        validate_spec(spec)


def test_exceeds_table_rows_cap_rejects():
    rows = [{"a": i} for i in range(MAX_TABLE_ROWS + 1)]
    components = {
        "c-root": _root_section(["t"]),
        "t": {
            "type": "Table",
            "props": {"columns": [{"key": "a", "label": "A"}], "rows": rows},
        },
    }
    spec = _spec_with(components)
    with pytest.raises(SpecValidationError):
        validate_spec(spec)


def test_missing_root_ref_rejects():
    spec = _spec_with(
        {"c-root": _root_section([])},
        root="c-does-not-exist",
    )
    with pytest.raises(SpecValidationError, match="root"):
        validate_spec(spec)


def test_unknown_section_children_ref_rejects():
    spec = _spec_with(
        {
            "c-root": _root_section(["c-ghost"]),  # references nothing
        }
    )
    with pytest.raises(SpecValidationError, match="unknown id"):
        validate_spec(spec)


def test_unknown_card_body_ref_rejects():
    spec = _spec_with(
        {
            "c-root": _root_section(["card"]),
            "card": {"type": "Card", "props": {"body": ["c-ghost"]}},
        }
    )
    with pytest.raises(SpecValidationError, match="unknown id"):
        validate_spec(spec)


def test_additional_properties_rejected_at_envelope():
    spec = _spec_with({"c-root": _root_section([])})
    spec["surprise"] = "field"
    with pytest.raises(SpecValidationError):
        validate_spec(spec)


def test_additional_properties_rejected_in_component_props():
    spec = _spec_with(
        {
            "c-root": _root_section(["h"]),
            "h": {
                "type": "Heading",
                "props": {"text": "Hello", "level": 1, "extraneous": True},
            },
        }
    )
    with pytest.raises(SpecValidationError):
        validate_spec(spec)


def test_non_dict_spec_rejects():
    with pytest.raises(SpecValidationError):
        validate_spec("not a dict")  # type: ignore[arg-type]


def test_missing_required_envelope_fields_rejects():
    incomplete = {"id": "x", "version": 1, "components": {}, "root": "c"}  # no `data`
    with pytest.raises(SpecValidationError):
        validate_spec(incomplete)


def test_heading_level_out_of_enum_rejects():
    spec = _spec_with(
        {
            "c-root": _root_section(["h"]),
            "h": {"type": "Heading", "props": {"text": "Hi", "level": 7}},
        }
    )
    with pytest.raises(SpecValidationError):
        validate_spec(spec)


def test_action_ref_unknown_kind_rejects():
    spec = _spec_with(
        {
            "c-root": _root_section(["a"]),
            "a": {
                "type": "Action",
                "props": {
                    "label": "x",
                    "kind": "primary",
                    "onClick": {"kind": "navigate", "url": "/somewhere"},
                },
            },
        }
    )
    with pytest.raises(SpecValidationError):
        validate_spec(spec)
