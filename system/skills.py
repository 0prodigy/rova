"""
system/skills.py — skill loader.

Phase 1 Slice 1b: previously, callers wired up each skill by hand-importing
`products.<slug>.skills.<name>.skill:run`. That hard-coded the path in
every entrypoint (CLI runner, future Inngest handler, etc.). This loader
turns the convention into a one-liner:

    from system.skills import load_skill
    from products.seo_auditor.product import PRODUCT

    run_fn = load_skill(PRODUCT, "site-crawl")
    result = await run_fn({"start_url": "https://example.com", "max_pages": 10})

Convention:
    Skill name        : kebab-case (matches product.yaml `skills:` entries)
    Module path       : <python_import_root>.skills.<skill_name_underscored>.skill
    Skill entry       : module-level async function `run(inputs: dict) -> dict`

Skill lookup is dynamic by importlib so adding a new skill is just dropping
a directory under `products/<slug>/skills/` — no registry edits.
"""

from __future__ import annotations

import importlib
from typing import Any, Awaitable, Callable

from system.product import Product

__all__ = ["load_skill", "SkillNotFoundError"]

SkillFn = Callable[[dict[str, Any]], Awaitable[dict[str, Any]]]


class SkillNotFoundError(LookupError):
    """Raised when a skill cannot be resolved for a product."""


def load_skill(product: Product, skill_name: str) -> SkillFn:
    """
    Resolve a skill's `run` callable by product + kebab-case skill name.

    Raises SkillNotFoundError if the module or `run` symbol is missing.
    """
    module_path = (
        f"{product.python_import_root}.skills."
        f"{skill_name.replace('-', '_')}.skill"
    )
    try:
        module = importlib.import_module(module_path)
    except ImportError as exc:
        raise SkillNotFoundError(
            f"Skill {skill_name!r} for product {product.slug!r} "
            f"not importable at {module_path!r}: {exc}"
        ) from exc
    run_fn = getattr(module, "run", None)
    if run_fn is None:
        raise SkillNotFoundError(
            f"Skill {skill_name!r} for product {product.slug!r} "
            f"has no `run` symbol in {module_path!r}"
        )
    return run_fn  # type: ignore[return-value]
