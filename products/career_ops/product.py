"""
products/career_ops — Product context singleton.

Skills under products/career_ops/skills/* import `PRODUCT` from here and
hand it to the engine helpers in `system/` so the schema (`ext_career_ops`)
is implicit, not hand-coded into every SQL string.
"""

from __future__ import annotations

from system.pricing import PricingMode
from system.product import Product

PRODUCT = Product(
    slug="career-ops",
    ext_schema="ext_career_ops",
    python_import_root="products.career_ops",
    pricing_mode=PricingMode.HOSTED_PAID,
)

__all__ = ["PRODUCT"]
