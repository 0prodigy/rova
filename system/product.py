"""
system/product.py — Product context dataclass.

A `Product` carries the per-product knobs the engine needs to apply
implicit-schema, skill-loading, and pricing-mode conventions:

    slug                — kebab-case product identifier (matches product.yaml)
    ext_schema          — Postgres schema owning the product's tables
                          (convention: ext_<slug_underscored>)
    python_import_root  — dotted Python package path to the product
                          (e.g. "products.seo_auditor")
    pricing_mode        — PricingMode used by `system.llm.llm_chat` to pick
                          BYOK vs. hosted-proxy. Defaults to HOSTED_PAID.

Each product publishes a module-level singleton at
`products/<slug_underscored>/product.py`:

    PRODUCT = Product(
        slug="seo-auditor",
        ext_schema="ext_seo_auditor",
        python_import_root="products.seo_auditor",
        pricing_mode=PricingMode.HOSTED_PAID,
    )
"""

from __future__ import annotations

from dataclasses import dataclass, field

from system.pricing import PricingMode


@dataclass(frozen=True, slots=True)
class Product:
    slug: str
    ext_schema: str
    python_import_root: str
    pricing_mode: PricingMode = field(default=PricingMode.HOSTED_PAID)
