"""
rova_agent.tools.registry.greenhouse_search — T-CODER-04 Greenhouse jobs board search.

Queries a public Greenhouse company board (no auth) and returns a normalized
list of job postings filtered client-side by keyword and location.

Endpoint:
    GET https://boards-api.greenhouse.io/v1/boards/<board_token>/jobs?content=true

Args (GreenhouseArgs):
    board_token: Greenhouse company slug (e.g. "stripe", "airbnb").
    query:       Optional case-insensitive substring matched against title + content.
    location:    Optional case-insensitive substring matched against location.name.
    limit:       Max jobs to return (default 25).

Returns dict::

    {
      "jobs": [
        {"id": "...", "title": "...", "company": "<board_token>",
         "location": "...", "url": "https://boards.greenhouse.io/...",
         "posted_at": "2026-04-...", "jd_text": "<rendered html→text>"}
      ],
      "count": int,
      "source": "greenhouse",
      # "error": "<reason>" only on failure
    }

Source attribution:
  - encode/httpx — async HTTP client (BSD-3)
  - waylonwalker/beautifulsoup4 — HTML parsing (MIT)
"""

from __future__ import annotations

from typing import Any, Type

import httpx
import structlog
from bs4 import BeautifulSoup
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

logger = structlog.get_logger(__name__)

_GREENHOUSE_API = "https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs"
_DEFAULT_TIMEOUT = 15.0


class GreenhouseArgs(BaseModel):
    """Validated arguments for greenhouse_search."""

    board_token: str = Field(
        ...,
        description="Greenhouse company board slug, e.g. 'stripe' or 'airbnb'.",
    )
    query: str | None = Field(
        default=None,
        description="Case-insensitive substring filter on job title + JD content.",
    )
    location: str | None = Field(
        default=None,
        description="Case-insensitive substring filter on the job's location.name.",
    )
    limit: int = Field(
        default=25,
        ge=1,
        le=200,
        description="Maximum number of jobs to return after filtering.",
    )


def _strip_html(raw: str | None) -> str:
    """Render Greenhouse JD HTML to plain text."""
    if not raw:
        return ""
    soup = BeautifulSoup(raw, "html.parser")
    return soup.get_text(separator=" ", strip=True)


def _matches_query(query: str, title: str, content_text: str) -> bool:
    needle = query.lower()
    return needle in title.lower() or needle in content_text.lower()


def _matches_location(location: str, loc_name: str) -> bool:
    return location.lower() in (loc_name or "").lower()


class Tool(BaseTool):
    """Query a Greenhouse company board for matching jobs (public JSON API, no auth)."""

    name: str = "greenhouse_search"
    description: str = (
        "Query a Greenhouse company board for jobs matching keywords/location."
    )
    args_schema: Type[BaseModel] = GreenhouseArgs

    # Registry metadata (kept for DB sidecar / routes/tools.py)
    category: str = "jobs"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> Any:  # type: ignore[override]
        raise NotImplementedError(
            "greenhouse_search is async-only; call via ainvoke()."
        )

    async def _arun(
        self,
        board_token: str,
        query: str | None = None,
        location: str | None = None,
        limit: int = 25,
        **kwargs: Any,
    ) -> dict:
        url = _GREENHOUSE_API.format(board_token=board_token)
        params = {"content": "true"}

        # Allow tests to inject an httpx.AsyncClient via kwargs without polluting schema.
        injected_client: httpx.AsyncClient | None = kwargs.get("_client")

        try:
            if injected_client is not None:
                resp = await injected_client.get(url, params=params)
            else:
                async with httpx.AsyncClient(timeout=_DEFAULT_TIMEOUT) as client:
                    resp = await client.get(url, params=params)
        except httpx.HTTPError as exc:
            logger.warning(
                "greenhouse_search.http_error",
                board_token=board_token,
                error=str(exc),
            )
            return {
                "jobs": [],
                "count": 0,
                "source": "greenhouse",
                "error": f"http_error:{type(exc).__name__}",
            }

        if resp.status_code == 404:
            logger.info(
                "greenhouse_search.board_not_found", board_token=board_token
            )
            return {
                "jobs": [],
                "count": 0,
                "source": "greenhouse",
                "error": "board_not_found",
            }

        if resp.status_code != 200:
            logger.warning(
                "greenhouse_search.non_200",
                board_token=board_token,
                status=resp.status_code,
            )
            return {
                "jobs": [],
                "count": 0,
                "source": "greenhouse",
                "error": f"http_{resp.status_code}",
            }

        try:
            payload = resp.json()
        except ValueError as exc:
            logger.warning(
                "greenhouse_search.bad_json",
                board_token=board_token,
                error=str(exc),
            )
            return {
                "jobs": [],
                "count": 0,
                "source": "greenhouse",
                "error": "bad_json",
            }

        raw_jobs = payload.get("jobs") or []
        out: list[dict] = []

        for job in raw_jobs:
            title = (job.get("title") or "").strip()
            jd_text = _strip_html(job.get("content"))
            loc_name = ((job.get("location") or {}).get("name") or "").strip()

            if query and not _matches_query(query, title, jd_text):
                continue
            if location and not _matches_location(location, loc_name):
                continue

            out.append(
                {
                    "id": str(job.get("id", "")),
                    "title": title,
                    "company": board_token,
                    "location": loc_name,
                    "url": job.get("absolute_url") or "",
                    "posted_at": job.get("updated_at") or job.get("first_published") or "",
                    "jd_text": jd_text,
                }
            )

            if len(out) >= limit:
                break

        logger.info(
            "greenhouse_search.done",
            board_token=board_token,
            returned=len(out),
            total_seen=len(raw_jobs),
            had_query=bool(query),
            had_location=bool(location),
        )

        return {
            "jobs": out,
            "count": len(out),
            "source": "greenhouse",
        }


__all__ = ["Tool", "GreenhouseArgs"]
