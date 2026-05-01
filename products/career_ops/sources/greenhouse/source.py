"""
products/career_ops/sources/greenhouse — Greenhouse public job-board source.

Adapted from github.com/santifer/career-ops (MIT) — endpoint shape and
JSON-parsing approach. Re-implemented against httpx + Greenhouse's
public boards-api.

Endpoint: https://boards-api.greenhouse.io/v1/boards/<token>/jobs?content=true
Returns: { "jobs": [ {id, title, location:{name}, content:<html>, absolute_url, updated_at, ...} ] }

Token list comes from the manifest's config.tokens (admin-curated). The
SourceQuery.keywords filter is a substring match against title +
description; SourceQuery.location is a substring match on
location.name. Cap respected via SourceQuery.limit.
"""

from __future__ import annotations

from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

import httpx
import structlog
import yaml

from products.career_ops.sources.types import JobPosting, SourceError, SourceQuery

logger = structlog.get_logger(__name__)

_API_TEMPLATE = "https://boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true"


class _HtmlToText(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._chunks: list[str] = []

    def handle_data(self, data: str) -> None:
        self._chunks.append(data)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in ("p", "br", "li", "h1", "h2", "h3", "h4"):
            self._chunks.append("\n")

    def text(self) -> str:
        return "".join(self._chunks)


def _html_to_md(html: str) -> str:
    if not html:
        return ""
    parser = _HtmlToText()
    parser.feed(html)
    text = parser.text()
    # Compact runs of blank lines.
    lines: list[str] = []
    blank = False
    for line in text.splitlines():
        s = line.strip()
        if not s:
            if not blank:
                lines.append("")
            blank = True
        else:
            lines.append(s)
            blank = False
    return "\n".join(lines)[:30_000]


def _load_manifest_config() -> dict[str, Any]:
    path = Path(__file__).resolve().parent / "manifest.yaml"
    raw = yaml.safe_load(path.read_text()) or {}
    return raw.get("config") or {}


def _load_manifest_tokens() -> list[str]:
    cfg = _load_manifest_config()
    tokens = cfg.get("tokens") or []
    if not isinstance(tokens, list):
        return []
    return [str(t) for t in tokens if t]


def _load_title_filters() -> tuple[list[str], list[str]]:
    cfg = _load_manifest_config()
    inc = cfg.get("title_include") or []
    exc = cfg.get("title_exclude") or []
    inc_l = [str(s).lower() for s in inc if s] if isinstance(inc, list) else []
    exc_l = [str(s).lower() for s in exc if s] if isinstance(exc, list) else []
    return inc_l, exc_l


def _title_pre_gate(title: str, include: list[str], exclude: list[str]) -> bool:
    """Manifest-level title filter, applied BEFORE the SourceQuery.keywords
    match. Exclude wins: if any exclude token is a substring of the
    lowercased title, drop the job. Otherwise, if include is non-empty,
    require at least one include token. Empty include + empty exclude =
    pass-through.
    """
    t = title.lower()
    for bad in exclude:
        if bad and bad in t:
            return False
    if include:
        return any(good in t for good in include if good)
    return True


def _matches_query(job_title: str, description_md: str, location: str | None, query: SourceQuery) -> bool:
    if query.keywords:
        haystack = f"{job_title}\n{description_md}\n{location or ''}".lower()
        if not any(k.lower() in haystack for k in query.keywords if k):
            return False
    if query.location:
        if (location or "").lower().find(query.location.lower()) < 0:
            return False
    return True


def _parse_posted_at(raw: dict[str, Any]) -> datetime | None:
    val = raw.get("updated_at") or raw.get("first_published")
    if not val:
        return None
    try:
        # Greenhouse returns ISO-8601 with offset like "2024-09-12T13:45:00-04:00"
        return datetime.fromisoformat(val.replace("Z", "+00:00"))
    except (ValueError, TypeError):
        return None


async def fetch(query: SourceQuery) -> list[JobPosting]:
    tokens = _load_manifest_tokens()
    if not tokens:
        raise SourceError(
            "greenhouse: no tokens configured in manifest.yaml",
            kind="schema_mismatch",
            retryable=False,
        )
    title_include, title_exclude = _load_title_filters()

    # Build per-token candidate lists (filtered) first, then round-robin
    # merge into the final list so a single board with many postings
    # doesn't crowd out smaller boards. This is the variety fix added in
    # Slice 1d after the v1 sequential walk concentrated all matches on
    # the first board (Anthropic) at small `limit`.
    per_token: list[list[JobPosting]] = []
    async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client:
        for token in tokens:
            url = _API_TEMPLATE.format(token=token)
            try:
                resp = await client.get(url)
            except Exception as exc:  # noqa: BLE001
                logger.warning("greenhouse.fetch_failed", token=token, error=str(exc))
                continue
            if resp.status_code == 429:
                raise SourceError(
                    f"greenhouse: rate-limited fetching {token}",
                    kind="rate_limit",
                    retryable=True,
                )
            if resp.status_code == 404:
                logger.warning("greenhouse.token_not_found", token=token)
                continue
            if resp.status_code >= 400:
                logger.warning(
                    "greenhouse.bad_status",
                    token=token,
                    status=resp.status_code,
                )
                continue
            try:
                payload = resp.json()
            except Exception as exc:  # noqa: BLE001
                logger.warning("greenhouse.parse_failed", token=token, error=str(exc))
                continue
            board_jobs: list[JobPosting] = []
            for raw in payload.get("jobs", []):
                title = raw.get("title", "")
                # Manifest-level title gate first — cheap substring check
                # that drops obvious non-engineering noise BEFORE we
                # bother building the description haystack.
                if not _title_pre_gate(title, title_include, title_exclude):
                    continue
                location = (raw.get("location") or {}).get("name")
                description_md = _html_to_md(raw.get("content") or "")
                if not _matches_query(title, description_md, location, query):
                    continue
                board_jobs.append(
                    JobPosting(
                        source_slug="greenhouse",
                        external_id=str(raw.get("id")),
                        title=title[:200],
                        company=token.title(),
                        location=location,
                        url=raw.get("absolute_url", ""),
                        description_md=description_md,
                        posted_at=_parse_posted_at(raw),
                        raw={"token": token, "departments": raw.get("departments")},
                    )
                )
            if board_jobs:
                per_token.append(board_jobs)

    # Round-robin merge: take one from each board until limit or all empty.
    out: list[JobPosting] = []
    while per_token and len(out) < query.limit:
        for bucket in list(per_token):
            if len(out) >= query.limit:
                break
            if bucket:
                out.append(bucket.pop(0))
        per_token = [b for b in per_token if b]
    return out
