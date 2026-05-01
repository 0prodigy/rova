"""
system/plugins.py — generic plugin loader keyed on `kind`.

Phase 1 Slice 1c: products want to declare per-kind plugin directories
(`sources/<slug>/manifest.yaml + entry.py`, `judges/<slug>/...`,
`templates/<slug>/...` later) and have the engine discover + load them
without each product writing its own loader.

Convention:
  products/<slug>/<kind>/<plugin_slug>/
    manifest.yaml   — name, kind, version, attribution, [config]
    source.py       — kind-specific entry module (or judge.py, template.py)
    THIRD_PARTY_*   — optional, for ported / wrapped OSS

discover(product, kind) → list of plugin directory paths
load(product, kind, slug) → loaded plugin module (caller picks the entry
   function — different kinds expose different entry names; we don't
   force a single shape because that breaks down at the second kind)

For Slice 1c the `kind` we exercise is `sources` (job-source plugin
under CareerOps). `judges/` and `templates/` follow in later slices.
A separate kind directory is `<kind_singular>s` — `sources/`,
`judges/`, `templates/`. The pluraliser is simple: kebab-case kind +
trailing 's' → directory name.

Manifest YAML is pure data — pyyaml-loaded; no eval, no dynamic import
from manifest values. The Python module that powers the plugin lives
next to the manifest.
"""

from __future__ import annotations

import importlib
from dataclasses import dataclass
from pathlib import Path
from types import ModuleType
from typing import Any

import structlog
import yaml

from system.product import Product

__all__ = ["discover", "load", "load_manifest", "PluginNotFoundError", "PluginManifest"]

logger = structlog.get_logger(__name__)


class PluginNotFoundError(LookupError):
    """Raised when a plugin can't be resolved for a product+kind+slug."""


@dataclass(frozen=True, slots=True)
class PluginManifest:
    name: str
    kind: str
    version: str
    attribution: dict[str, Any] | None
    config: dict[str, Any] | None
    raw: dict[str, Any]


def _kind_dir(kind: str) -> str:
    """sources, judges, templates — kind name + trailing 's'.

    Allow already-plural inputs by checking if the directory exists.
    """
    return kind if kind.endswith("s") else f"{kind}s"


def _product_root(product: Product) -> Path:
    """Locate the product's directory on disk via its python_import_root."""
    module = importlib.import_module(product.python_import_root)
    if module.__file__ is None:
        raise PluginNotFoundError(
            f"Product {product.slug!r} has no __file__ — cannot locate on disk."
        )
    return Path(module.__file__).parent


def discover(product: Product, kind: str) -> list[str]:
    """
    Return slugs of every plugin directory found under
    products/<slug>/<kind_dir>/.

    A plugin directory is one with a `manifest.yaml`. Sub-directories without
    a manifest are ignored.
    """
    root = _product_root(product) / _kind_dir(kind)
    if not root.exists():
        return []
    out: list[str] = []
    for child in sorted(root.iterdir()):
        if not child.is_dir():
            continue
        if (child / "manifest.yaml").exists():
            out.append(child.name)
    return out


def load_manifest(product: Product, kind: str, plugin_slug: str) -> PluginManifest:
    """Parse `manifest.yaml` for a single plugin."""
    root = _product_root(product) / _kind_dir(kind) / plugin_slug
    manifest_path = root / "manifest.yaml"
    if not manifest_path.exists():
        raise PluginNotFoundError(
            f"No manifest.yaml at {manifest_path}"
        )
    raw = yaml.safe_load(manifest_path.read_text()) or {}
    return PluginManifest(
        name=raw.get("name", plugin_slug),
        kind=raw.get("kind", kind),
        version=str(raw.get("version", "0.0.0")),
        attribution=raw.get("attribution"),
        config=raw.get("config"),
        raw=raw,
    )


def load(product: Product, kind: str, plugin_slug: str) -> ModuleType:
    """
    Import the plugin module for a given kind. Module path convention:

        <python_import_root>.<kind_dir>.<plugin_slug_underscored>.<entry>

    where <entry> is:
        sources   → "source"
        judges    → "judge"
        templates → "template"
        (other)   → kind name singular (kind without trailing 's')

    Caller picks which functions/symbols to use.
    """
    kdir = _kind_dir(kind)
    entry_map = {
        "sources": "source",
        "judges": "judge",
        "templates": "template",
    }
    entry = entry_map.get(kdir, kdir.rstrip("s"))
    module_path = (
        f"{product.python_import_root}.{kdir}."
        f"{plugin_slug.replace('-', '_')}.{entry}"
    )
    try:
        return importlib.import_module(module_path)
    except ImportError as exc:
        raise PluginNotFoundError(
            f"Plugin {plugin_slug!r} ({kind!r}) for product "
            f"{product.slug!r} not importable at {module_path!r}: {exc}"
        ) from exc
