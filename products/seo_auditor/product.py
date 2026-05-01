"""
products/seo_auditor — Product context singleton.

Skills under products/seo_auditor/skills/* import `PRODUCT` from here and
hand it to the engine helpers in `system/` so the schema (`ext_seo_auditor`)
is implicit, not hand-coded into every SQL string.
"""

from __future__ import annotations

from system.pricing import PricingMode
from system.product import Product

PRODUCT = Product(
    slug="seo-auditor",
    ext_schema="ext_seo_auditor",
    python_import_root="products.seo_auditor",
    pricing_mode=PricingMode.HOSTED_PAID,
)

__all__ = ["PRODUCT"]
