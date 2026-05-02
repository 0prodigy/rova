"""
system/starters.py — load a product's `ui_starter.json` for UISurface.get_or_create.

Phase 2 Slice 2f introduces the convention: every product that wants to
ship a non-trivial first-visit dashboard drops a `ui_starter.json` into
its directory (e.g. `products/seo_auditor/ui_starter.json`). The page
route loads it on first user visit and passes the dict into
``UISurface.get_or_create(starter=...)``; the engine validates against
the 12-component catalog before persisting.

This is shared infrastructure, not SEO-Auditor-specific. CareerOps
will adopt the same pattern in Phase 2.5 when it refactors onto the
primitive (the primary 2f deferral).

Slug normalisation:

    Product slugs are hyphenated (`"seo-auditor"`, `"career-ops"`)
    while directory names are underscored (`products/seo_auditor/`,
    `products/career_ops/`) per Python package rules. The loader
    accepts either form and resolves to the underscore directory
    automatically — callers don't have to remember which side of the
    fence they're on.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import structlog

__all__ = ["load_starter", "PRODUCTS_ROOT"]

logger = structlog.get_logger(__name__)

# `system/` is a sibling of `products/` at repo root.
PRODUCTS_ROOT: Path = Path(__file__).resolve().parent.parent / "products"


def _slug_to_dir(slug: str) -> str:
    """Translate a product slug ("seo-auditor") to its package dir name ("seo_auditor")."""
    return slug.replace("-", "_")


def load_starter(product: str) -> dict[str, Any] | None:
    """Read `products/<slug>/ui_starter.json` and return it as a dict.

    Returns ``None`` if the file is absent — the caller (UISurface.get_or_create)
    falls back to an Empty-component placeholder. Any other failure (malformed
    JSON, file unreadable) raises so the operator sees the breakage; a silent
    fallback would hide a product that *intended* to ship a starter but
    shipped a typo.

    The returned dict is NOT validated here — `UISurface.get_or_create` runs
    `validate_spec` before persisting, which is the single chokepoint for the
    catalog rules. Validating twice would just risk drift between the two call
    sites.
    """
    dir_name = _slug_to_dir(product)
    path = PRODUCTS_ROOT / dir_name / "ui_starter.json"
    if not path.exists():
        logger.info(
            "system.starters.not_found",
            product=product,
            dir_name=dir_name,
            path=str(path),
        )
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:  # JSONDecodeError / OSError
        logger.error(
            "system.starters.load_failed",
            product=product,
            path=str(path),
            error=str(exc),
        )
        raise
