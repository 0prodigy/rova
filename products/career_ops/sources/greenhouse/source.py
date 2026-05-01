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


def _load_manifest_tokens() -> list[str]:
    path = Path(__file__).resolve().parent / "manifest.yaml"
    raw = yaml.safe_load(path.read_text()) or {}
    cfg = raw.get("config") or {}
    tokens = cfg.get("tokens") or []
    if not isinstance(tokens, list):
        return []
    return [str(t) for t in tokens if t]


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

    out: list[JobPosting] = []
    async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client:
        for token in tokens:
            if len(out) >= query.limit:
                break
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
            for raw in payload.get("jobs", []):
                if len(out) >= query.limit:
                    break
                title = raw.get("title", "")
                location = (raw.get("location") or {}).get("name")
                description_md = _html_to_md(raw.get("content") or "")
                if not _matches_query(title, description_md, location, query):
                    continue
                out.append(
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
    return out
