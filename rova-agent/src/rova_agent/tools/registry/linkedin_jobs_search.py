"""
rova_agent.tools.registry.linkedin_jobs_search — T-CODER-08 LinkedInJobsSearchTool.

LinkedIn does not expose a public job-search API and aggressively blocks
scraping. The pragmatic v1 here fetches the *unauthenticated guest* "see more
job postings" endpoint that LinkedIn uses for its public preview widget:

    GET https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search

That endpoint returns a chunk of HTML (a list of `<li>` cards) — no auth, no
JSON. We parse the cards with BeautifulSoup and return a structured shape
that mirrors the other job-source tools (lever_search, greenhouse_search).

When LinkedIn blocks the request (HTTP 429 / 403 / 999) we return a
structured `error: "blocked"` payload so the caller can branch (e.g. fall
back to a `web_search` over `site:linkedin.com/jobs`). We never raise.

Note: `jd_text` is intentionally `null` on this endpoint — fetching the JD
body requires a separate per-job detail call (the executor should chain
`web_fetch` on `url` afterwards if it needs the JD text).
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any, Literal, Type

import httpx
import structlog
from bs4 import BeautifulSoup
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

logger = structlog.get_logger(__name__)

LINKEDIN_GUEST_SEARCH = (
    "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search"
)

# LinkedIn search filter mappings.
#   f_WT  — Workplace Type:    1=onsite, 2=remote, 3=hybrid
#   f_TPR — Time Posted Range: r86400=24h, r604800=7d, r2592000=30d
_REMOTE_TO_F_WT = {
    "remote": "2",
    "hybrid": "3",
    "onsite": "1",
}
_POSTED_TO_F_TPR = {
    "24h": "r86400",
    "7d": "r604800",
    "30d": "r2592000",
}
_POSTED_TO_TIMEDELTA = {
    "24h": timedelta(days=1),
    "7d": timedelta(days=7),
    "30d": timedelta(days=30),
}

# A vaguely realistic UA — LinkedIn 999s obvious bot strings.
_USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0.0.0 Safari/537.36"
)

_BLOCKED_STATUSES = {429, 403, 999}

# LinkedIn job URLs look like .../jobs/view/<title-slug>-<numeric-id>?...
# or .../jobs/view/<numeric-id>. We extract the trailing numeric id.
_ID_RE = re.compile(r"(\d{6,})")


class LinkedInJobsArgs(BaseModel):
    """Validated args for linkedin_jobs_search."""

    query: str = Field(
        ...,
        description="Free-text search query, e.g. 'senior backend engineer'.",
    )
    location: str | None = Field(
        default=None,
        description="Optional location filter, e.g. 'United States' or 'Berlin'.",
    )
    remote: Literal["any", "remote", "hybrid", "onsite"] = Field(
        default="any",
        description="Workplace type filter (maps to LinkedIn f_WT).",
    )
    posted_within: Literal["any", "24h", "7d", "30d"] = Field(
        default="any",
        description="Time-posted filter (maps to LinkedIn f_TPR).",
    )
    limit: int = Field(
        default=25,
        ge=1,
        le=100,
        description="Max number of postings to return (also passed as pageSize).",
    )


def _extract_job_id(url: str) -> str:
    """Pull the numeric job id out of a LinkedIn job URL."""
    if not url:
        return ""
    m = _ID_RE.search(url)
    return m.group(1) if m else ""


def _approx_iso_from_relative(text: str, *, now: datetime | None = None) -> str | None:
    """Best-effort: convert phrases like '3 days ago' / '2 hours ago' to ISO 8601 UTC.

    Returns None when we can't parse the phrase. Intentionally approximate.
    """
    if not text:
        return None
    txt = text.strip().lower()
    now = now or datetime.now(timezone.utc)

    m = re.search(r"(\d+)\s+(minute|hour|day|week|month)s?\s+ago", txt)
    if not m:
        return None
    n = int(m.group(1))
    unit = m.group(2)
    if unit == "minute":
        delta = timedelta(minutes=n)
    elif unit == "hour":
        delta = timedelta(hours=n)
    elif unit == "day":
        delta = timedelta(days=n)
    elif unit == "week":
        delta = timedelta(weeks=n)
    elif unit == "month":
        delta = timedelta(days=30 * n)
    else:
        return None
    return (now - delta).isoformat()


def _parse_card(card: Any) -> dict[str, Any] | None:
    """Parse a single `<li class="base-card">` into our normalized shape.

    Returns None when the card is missing required fields (e.g. no <a> tag).
    """
    a = card.find("a", href=True)
    if a is None:
        return None
    raw_url = (a.get("href") or "").strip()
    if not raw_url:
        return None
    # Strip query/fragment for stability.
    url = raw_url.split("?", 1)[0].split("#", 1)[0]
    job_id = _extract_job_id(url) or _extract_job_id(raw_url)

    def _text(selector_class: str) -> str:
        el = card.find(class_=selector_class)
        if el is None:
            return ""
        return el.get_text(separator=" ", strip=True)

    title = _text("base-search-card__title")
    company = _text("base-search-card__subtitle")
    location = _text("job-search-card__location")
    posted_rel = _text("job-search-card__listdate")

    if not title:
        return None

    return {
        "id": job_id,
        "title": title,
        "company": company,
        "location": location,
        "url": url,
        "posted_at": _approx_iso_from_relative(posted_rel),
        "jd_text": None,  # Not available on this endpoint.
    }


def _parse_html(html: str) -> list[dict[str, Any]]:
    soup = BeautifulSoup(html, "html.parser")
    cards = soup.find_all("li", class_="base-card")
    if not cards:
        # Older variants render the card as the top-level element; try that too.
        cards = soup.find_all(class_="base-card")
    jobs: list[dict[str, Any]] = []
    for card in cards:
        parsed = _parse_card(card)
        if parsed is not None:
            jobs.append(parsed)
    return jobs


class Tool(BaseTool):
    """Search LinkedIn Jobs via the unauthenticated guest endpoint (HTML scrape)."""

    name: str = "linkedin_jobs_search"
    description: str = (
        "Search LinkedIn Jobs (unauthenticated guest endpoint) and return structured postings."
    )
    args_schema: Type[BaseModel] = LinkedInJobsArgs

    category: str = "jobs"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> str:
        raise NotImplementedError("LinkedInJobsSearchTool is async-only; use ainvoke.")

    async def _arun(
        self,
        query: str,
        location: str | None = None,
        remote: str = "any",
        posted_within: str = "any",
        limit: int = 25,
        **kwargs: Any,
    ) -> dict[str, Any]:
        params: dict[str, Any] = {
            "keywords": query,
            "start": "0",
            "pageSize": str(limit),
        }
        if location:
            params["location"] = location
        if remote in _REMOTE_TO_F_WT:
            params["f_WT"] = _REMOTE_TO_F_WT[remote]
        if posted_within in _POSTED_TO_F_TPR:
            params["f_TPR"] = _POSTED_TO_F_TPR[posted_within]

        headers = {
            "User-Agent": _USER_AGENT,
            "Accept": "text/html,application/xhtml+xml",
        }

        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.get(
                    LINKEDIN_GUEST_SEARCH, params=params, headers=headers
                )
        except httpx.HTTPError as exc:
            logger.warning("linkedin_jobs_search.http_error", error=str(exc))
            return {
                "jobs": [],
                "count": 0,
                "source": "linkedin",
                "error": f"http_error: {exc}",
            }

        if resp.status_code in _BLOCKED_STATUSES:
            logger.warning(
                "linkedin_jobs_search.blocked",
                status=resp.status_code,
                query=query,
            )
            return {
                "jobs": [],
                "count": 0,
                "source": "linkedin",
                "error": "blocked",
                "status": resp.status_code,
            }

        if resp.status_code != 200:
            return {
                "jobs": [],
                "count": 0,
                "source": "linkedin",
                "status": resp.status_code,
                "error": f"non_200: {resp.status_code}",
            }

        html = resp.text or ""
        if not html.strip():
            return {
                "jobs": [],
                "count": 0,
                "source": "linkedin",
                "error": "no_results",
            }

        jobs = _parse_html(html)
        if not jobs:
            return {
                "jobs": [],
                "count": 0,
                "source": "linkedin",
                "error": "no_results",
            }

        if len(jobs) > limit:
            jobs = jobs[:limit]

        logger.info(
            "linkedin_jobs_search.done",
            query=query,
            location=location,
            remote=remote,
            posted_within=posted_within,
            returned=len(jobs),
        )
        return {
            "jobs": jobs,
            "count": len(jobs),
            "source": "linkedin",
        }
