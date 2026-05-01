"""
system/ — engine façade for Rova product factory.

Phase 1 Slice 1b: extract a thin engine namespace so products/<slug>/skills/
stop reaching into rova_agent internals directly. Surfaces the four pain
points surfaced by Slice 1a (db pool access, ext_<slug> schema literal,
LLM client, skill loading).

Migration scope is intentionally narrow — this is NOT a relocation of
rova_agent; rova_agent/ stays put as the runtime host. system/ is a
re-exporting + small-helper layer that products import from.

Usage from a product skill:

    from system.db import query, execute, acquire
    from system.llm import llm_chat
    from products.seo_auditor.product import PRODUCT

    rows = await query(PRODUCT, "SELECT * FROM {schema}.pages WHERE audit_id=$1::uuid", audit_id)
"""

from system.pricing import PricingMode
from system.product import Product

__all__ = ["Product", "PricingMode"]
