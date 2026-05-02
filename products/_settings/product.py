"""
products/_settings — Settings meta-product.

Phase 2 Slice 2g-billing / commit 3. The `/settings` page eats Rova's own
dog food: it renders through the same UI-surface engine primitive every
product uses. To keep the convention uniform — surface row keyed by
(user_id, goal_id), starter loaded via `system.starters.load_starter` —
we expose a singleton Product whose slug is `_settings`.

The leading underscore signals "this is the engine's own settings, not a
user-facing product". `_slug_to_dir` only translates `-` → `_`, so
``products/_settings/`` resolves cleanly. There is no `ext_<slug>`
schema — all settings reads/writes target existing public tables
(`subscriptions`, `user_llm_keys`, `plans`, `agent_runs`); we still set
`ext_schema` to a placeholder for the dataclass contract but no skill
under this product issues SQL through it.

Pricing mode is HOSTED_PAID for symmetry; it isn't actually consulted
because `_settings` has no skills.
"""

from __future__ import annotations

from system.pricing import PricingMode
from system.product import Product

PRODUCT = Product(
    slug="_settings",
    ext_schema="public",
    python_import_root="products._settings",
    pricing_mode=PricingMode.HOSTED_PAID,
)

__all__ = ["PRODUCT"]
