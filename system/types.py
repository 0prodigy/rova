"""
system/types.py — shared types.

Phase 1 Slice 1b: minimal on purpose. As the second product (Content
Creator) lands and surfaces shared types — finding/severity ladders,
artifact descriptors, etc. — they accrue here.

For now:
    Product (re-exported from system.product) — the only shared type
    products need today.
"""

from __future__ import annotations

from system.product import Product

__all__ = ["Product"]
