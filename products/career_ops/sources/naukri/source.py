"""products/career_ops/sources/naukri — SKELETON.

Defer to a later slice. Raising not_implemented lets find-jobs see the
plugin in discover() but skip it cleanly without crashing the run.
"""

from __future__ import annotations

from products.career_ops.sources.types import JobPosting, SourceError, SourceQuery


async def fetch(query: SourceQuery) -> list[JobPosting]:
    raise SourceError(
        "naukri source not yet implemented",
        kind="not_implemented",
        retryable=False,
    )
