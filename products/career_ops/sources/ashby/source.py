"""products/career_ops/sources/ashby — SKELETON."""

from __future__ import annotations

from products.career_ops.sources.types import JobPosting, SourceError, SourceQuery


async def fetch(query: SourceQuery) -> list[JobPosting]:
    raise SourceError(
        "ashby source not yet implemented",
        kind="not_implemented",
        retryable=False,
    )
