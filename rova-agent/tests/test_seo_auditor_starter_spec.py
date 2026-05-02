"""
Tests for products/seo_auditor/ui_starter.json — Phase 2 Slice 2f.

The starter spec is what UISurface.get_or_create persists on first
visit. If it fails the 12-component catalog validator, the page would
500 the moment the user lands. We catch that here as a unit test
rather than at the seam.

We also smoke the loader (system/starters.load_starter) so the
product-slug → dir-name translation ("seo-auditor" -> "seo_auditor")
stays correct as more products land.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from system.component_schema import COMPONENT_TYPES, validate_spec
from system.starters import PRODUCTS_ROOT, load_starter


SEO_STARTER_PATH = PRODUCTS_ROOT / "seo_auditor" / "ui_starter.json"


def test_seo_auditor_starter_file_exists() -> None:
    assert SEO_STARTER_PATH.exists(), (
        f"Slice 2f promises {SEO_STARTER_PATH} ships with the product"
    )


def test_seo_auditor_starter_validates_against_catalog() -> None:
    """The full envelope must pass system.component_schema.validate_spec.

    This is the gate UISurface.get_or_create runs before persisting; if
    we ship a malformed starter the surface would never come up.
    """
    spec = json.loads(SEO_STARTER_PATH.read_text(encoding="utf-8"))
    validate_spec(spec)  # raises SpecValidationError on failure


def test_seo_auditor_starter_shape_matches_brief() -> None:
    """Slice 2f spec calls for: Section root with Heading, KPI grid (pages /
    findings / high-severity), and an Empty state."""
    spec = json.loads(SEO_STARTER_PATH.read_text(encoding="utf-8"))
    assert spec["root"] == "a-root"
    components = spec["components"]
    root = components[spec["root"]]
    assert root["type"] == "Section"
    assert root["props"]["title"] == "SEO Audit"

    # Every child id resolves; the Section carries Heading + 3 KPIs + Empty.
    children = root["props"]["children"]
    types_in_order = [components[cid]["type"] for cid in children]
    assert types_in_order.count("Heading") == 1
    assert types_in_order.count("KPI") == 3
    assert types_in_order.count("Empty") == 1
    # All component types referenced must be in the catalog.
    for comp in components.values():
        assert comp["type"] in COMPONENT_TYPES

    # KPI labels: "Pages crawled", "Findings detected", "High-severity"
    # (matched by partial contains so we don't pin to exact wording).
    kpi_labels = [
        components[cid]["props"]["label"] for cid in children
        if components[cid]["type"] == "KPI"
    ]
    assert any("Pages" in lbl for lbl in kpi_labels)
    assert any("Findings" in lbl for lbl in kpi_labels)
    assert any("High" in lbl or "high" in lbl for lbl in kpi_labels)

    # Empty body should hint at chat-driven URL intake.
    empty = next(
        components[cid] for cid in children if components[cid]["type"] == "Empty"
    )
    assert "URL" in empty["props"].get("body", "") or "url" in empty["props"].get(
        "body", ""
    )


def test_load_starter_resolves_slug_to_dir() -> None:
    """load_starter("seo-auditor") -> dict, not None."""
    spec = load_starter("seo-auditor")
    assert spec is not None
    assert spec["root"] == "a-root"


def test_load_starter_accepts_underscored_slug_too() -> None:
    """Robust to the caller passing the dir name instead of the slug."""
    spec = load_starter("seo_auditor")
    assert spec is not None


def test_load_starter_missing_returns_none() -> None:
    """A product without a starter file silently returns None; UISurface
    falls back to an Empty-component placeholder."""
    assert load_starter("nonexistent-product-xyz") is None


def test_load_starter_each_call_returns_fresh_dict() -> None:
    """Defensive: callers (UISurface.get_or_create) deepcopy and mutate
    the dict (set id/version). If load_starter leaked the same object,
    sequential calls could see prior mutations."""
    a = load_starter("seo-auditor")
    b = load_starter("seo-auditor")
    assert a is not None and b is not None
    assert a is not b
    # Mutating one must not bleed into the other.
    a["mutated"] = True
    assert "mutated" not in b
