"""
rova_agent.tools.registry.lever_search — T-CODER-05 LeverSearchTool.

Queries a Lever company board (public JSON endpoint, no auth required) and
returns matching postings. Pairs with greenhouse_search (T-CODER-04) to cover
the two largest ATS systems for the Jobright-style daily digest.

Endpoint: GET https://api.lever.co/v0/postings/{company}?mode=json

The response is a JSON array of postings; we filter client-side by query
(title substring, case-insensitive) and location (substring, case-insensitive).

The description is rendered HTML — we strip tags via BeautifulSoup so the
returned `jd_text` is plain text suitable for embedding/skill matching.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Type

import httpx
import structlog
from bs4 import BeautifulSoup
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

logger = structlog.get_logger(__name__)

LEVER_API = "https://api.lever.co/v0/postings/{company}"


class LeverArgs(BaseModel):
    """Validated args for lever_search."""

    company: str = Field(
        ...,
        description="Lever company slug, e.g. 'netflix' (the path segment in jobs.lever.co/<slug>).",
    )
    query: str | None = Field(
        default=None,
        description="Optional title substring to match (case-insensitive).",
    )
    location: str | None = Field(
        default=None,
        description="Optional location substring to match (case-insensitive).",
    )
    limit: int = Field(
        default=25,
        ge=1,
        le=200,
        description="Max number of postings to return after filtering.",
    )


def _render_jd_text(posting: dict[str, Any]) -> str:
    """Build a plain-text JD by joining description + lists, stripping HTML."""
    parts: list[str] = []
    desc = posting.get("description")
    if desc:
        parts.append(str(desc))
    for lst in posting.get("lists", []) or []:
        name = lst.get("text") or ""
        content = lst.get("content") or ""
        if name:
            parts.append(f"<h3>{name}</h3>")
        if content:
            parts.append(str(content))
    additional = posting.get("additional")
    if additional:
        parts.append(str(additional))

    html = "\n".join(parts)
    if not html:
        return ""
    soup = BeautifulSoup(html, "html.parser")
    text = soup.get_text(separator="\n").strip()
    # Collapse runs of blank lines
    lines = [ln.strip() for ln in text.splitlines()]
    return "\n".join(ln for ln in lines if ln)


def _format_posted_at(created_at: Any) -> str | None:
    """Lever's `createdAt` is epoch milliseconds. Convert to ISO 8601 UTC."""
    if created_at is None:
        return None
    try:
        ms = int(created_at)
    except (TypeError, ValueError):
        return None
    try:
        dt = datetime.fromtimestamp(ms / 1000.0, tz=timezone.utc)
    except (OverflowError, OSError, ValueError):
        return None
    return dt.isoformat()


def _normalize(posting: dict[str, Any], company: str) -> dict[str, Any]:
    cats = posting.get("categories") or {}
    return {
        "id": posting.get("id", ""),
        "title": posting.get("text", "") or "",
        "company": company,
        "location": cats.get("location", "") or "",
        "url": posting.get("hostedUrl", "") or posting.get("applyUrl", "") or "",
        "posted_at": _format_posted_at(posting.get("createdAt")),
        "jd_text": _render_jd_text(posting),
    }


class Tool(BaseTool):
    """Query a Lever company board (public JSON) for jobs matching keywords/location."""

    name: str = "lever_search"
    description: str = "Query a Lever company board for jobs by title/location (public, no auth)."
    args_schema: Type[BaseModel] = LeverArgs

    category: str = "jobs"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> str:
        raise NotImplementedError("LeverSearchTool is async-only; use ainvoke.")

    async def _arun(
        self,
        company: str,
        query: str | None = None,
        location: str | None = None,
        limit: int = 25,
        **kwargs: Any,
    ) -> dict[str, Any]:
        url = LEVER_API.format(company=company)
        params = {"mode": "json"}
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.get(url, params=params)
        except httpx.HTTPError as exc:
            logger.warning("lever_search.http_error", company=company, error=str(exc))
            return {
                "jobs": [],
                "count": 0,
                "source": "lever",
                "error": f"http_error: {exc}",
            }

        if resp.status_code == 404:
            return {
                "jobs": [],
                "count": 0,
                "source": "lever",
                "error": "company_not_found",
            }
        if resp.status_code != 200:
            return {
                "jobs": [],
                "count": 0,
                "source": "lever",
                "status": resp.status_code,
                "error": f"non_200: {resp.status_code}",
            }

        try:
            postings = resp.json()
        except ValueError as exc:
            return {
                "jobs": [],
                "count": 0,
                "source": "lever",
                "error": f"invalid_json: {exc}",
            }

        if not isinstance(postings, list):
            return {
                "jobs": [],
                "count": 0,
                "source": "lever",
                "error": "unexpected_payload",
            }

        q_lc = query.lower().strip() if query else None
        loc_lc = location.lower().strip() if location else None

        jobs: list[dict[str, Any]] = []
        for posting in postings:
            if not isinstance(posting, dict):
                continue
            normalized = _normalize(posting, company=company)
            if q_lc and q_lc not in normalized["title"].lower():
                continue
            if loc_lc and loc_lc not in (normalized["location"] or "").lower():
                continue
            jobs.append(normalized)
            if len(jobs) >= limit:
                break

        logger.info(
            "lever_search.done",
            company=company,
            returned=len(jobs),
            query=query,
            location=location,
        )
        return {
            "jobs": jobs,
            "count": len(jobs),
            "source": "lever",
        }
