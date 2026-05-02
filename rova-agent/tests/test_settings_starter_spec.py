"""
Tests for products/_settings/ui_starter.json — Phase 2 Slice 2g-billing.

The settings page lazy-creates a `ui_surface` row from this starter on
first visit. If the spec fails the 12-component catalog validator the
page would 500 the moment any user lands on /settings. We catch that
here as a unit test rather than at the seam.

Same shape as `test_seo_auditor_starter_spec.py` — keep them in
lock-step so future products picking up the convention have a
copy-paste blueprint.
"""

from __future__ import annotations

import json

import pytest

from system.component_schema import COMPONENT_TYPES, validate_spec
from system.starters import PRODUCTS_ROOT, load_starter


SETTINGS_STARTER_PATH = PRODUCTS_ROOT / "_settings" / "ui_starter.json"


def test_settings_starter_file_exists() -> None:
    assert SETTINGS_STARTER_PATH.exists(), (
        f"Slice 2g-billing/3 promises {SETTINGS_STARTER_PATH} ships with the product"
    )


def test_settings_starter_is_valid_json() -> None:
    data = json.loads(SETTINGS_STARTER_PATH.read_text(encoding="utf-8"))
    assert isinstance(data, dict), "starter must deserialise to an object"


def test_settings_starter_passes_catalog_validator() -> None:
    spec = json.loads(SETTINGS_STARTER_PATH.read_text(encoding="utf-8"))
    # validate_spec raises on failure; catch and re-raise with a friendlier
    # message so a regression test reads cleanly.
    try:
        validate_spec(spec)
    except Exception as exc:  # noqa: BLE001
        pytest.fail(f"settings starter spec is invalid: {exc}")


def test_settings_starter_only_uses_known_component_types() -> None:
    spec = json.loads(SETTINGS_STARTER_PATH.read_text(encoding="utf-8"))
    for cid, comp in spec["components"].items():
        assert comp["type"] in COMPONENT_TYPES, (
            f"unknown component type {comp['type']!r} at {cid}"
        )


def test_settings_starter_loads_via_loader() -> None:
    """Slug ('_settings') → dir name ('_settings') translation works."""
    loaded = load_starter("_settings")
    assert loaded is not None, "loader returned None for _settings"
    assert loaded["id"] == "settings-starter"
    assert "components" in loaded


def test_settings_starter_has_three_kpis_and_four_cards() -> None:
    """Lock the structural promise the page derives data into."""
    spec = json.loads(SETTINGS_STARTER_PATH.read_text(encoding="utf-8"))
    kpi_ids = {
        cid for cid, c in spec["components"].items() if c["type"] == "KPI"
    }
    card_ids = {
        cid for cid, c in spec["components"].items() if c["type"] == "Card"
    }
    assert kpi_ids == {"s-kpi-plan", "s-kpi-runs", "s-kpi-next"}, kpi_ids
    assert card_ids == {
        "s-card-keys",
        "s-card-plans",
        "s-card-enterprise",
        "s-card-danger",
    }, card_ids


def test_settings_starter_data_is_empty_object() -> None:
    """Persisted spec must carry an empty `data`; the page populates per-request."""
    spec = json.loads(SETTINGS_STARTER_PATH.read_text(encoding="utf-8"))
    assert spec["data"] == {}, (
        "starter row must persist with empty data; the SSR page derives "
        "data per-request and never writes it back to the row"
    )
