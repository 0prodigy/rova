"""
products/career_ops/sources/types.py — job-source plugin types.

Per architect's plugin contract:
  - SourceQuery: input shape for fetch()
  - JobPosting: normalized output one row per posting
  - SourceError: typed exception with kind + retryable

These live INSIDE the product (engine stays domain-agnostic). The engine's
generic plugin loader (system.plugins.load) imports the source.py module;
the module exposes async fetch(query: SourceQuery) -> list[JobPosting].
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal

__all__ = ["SourceQuery", "JobPosting", "SourceError"]


@dataclass(frozen=True, slots=True)
class SourceQuery:
    keywords: list[str]
    location: str | None = None
    seniority: str | None = None
    limit: int = 25
    raw_url: str | None = None  # url_paste-style sources read this


@dataclass(frozen=True, slots=True)
class JobPosting:
    source_slug: str           # e.g. "url_paste", "greenhouse"
    external_id: str           # source-stable id (slug, posting id, hash of URL)
    title: str
    company: str
    location: str | None
    url: str
    description_md: str        # markdown; may be empty if source doesn't expose
    posted_at: datetime | None
    raw: dict[str, Any] = field(default_factory=dict)


SourceErrorKind = Literal[
    "rate_limit",
    "blocked",
    "not_found",
    "schema_mismatch",
    "not_implemented",
]


class SourceError(Exception):
    """Typed source-plugin failure. `retryable=True` lets the harness
    retry under a backoff policy."""

    def __init__(
        self,
        message: str,
        *,
        kind: SourceErrorKind,
        retryable: bool = False,
    ) -> None:
        super().__init__(message)
        self.kind = kind
        self.retryable = retryable
