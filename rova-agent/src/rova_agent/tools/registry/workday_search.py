"""
rova_agent.tools.registry.workday_search — T-CODER-09 WorkdaySearchTool.

Workday hosts the careers sites for most Fortune-500 / enterprise companies.
Each tenant exposes a JSON endpoint at:

    https://{tenant}.{cluster}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs

where `cluster` is one of `wd1`, `wd2`, `wd3`, `wd5` and `site` is the tenant's
"career site" slug (commonly `External`, `Careers`, or `Engineering`). The
endpoint accepts a POST with a JSON body and returns structured JSON — no auth
required.

Pairs with greenhouse_search (T-CODER-04) and lever_search (T-CODER-05) to
cover the three major ATS systems for the Jobright-style daily digest.
"""

from __future__ import annotations

from typing import Any, Type

import httpx
import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

logger = structlog.get_logger(__name__)

WORKDAY_URL = "https://{tenant}.{cluster}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs"
BASE_URL = "https://{tenant}.{cluster}.myworkdayjobs.com"


class WorkdayArgs(BaseModel):
    """Validated args for workday_search."""

    tenant: str = Field(
        ...,
        description="Workday tenant slug, e.g. 'salesforce' or 'nvidia' (the subdomain).",
    )
    site: str = Field(
        default="External",
        description="Workday career site slug (e.g. 'External', 'Careers', 'Engineering').",
    )
    cluster: str = Field(
        default="wd1",
        description="Workday cluster: typically wd1, wd2, wd3, or wd5.",
    )
    query: str | None = Field(
        default=None,
        description="Optional keyword to send as `searchText` to the Workday endpoint.",
    )
    location: str | None = Field(
        default=None,
        description="Optional location substring; added to appliedFacets.locations.",
    )
    limit: int = Field(
        default=25,
        ge=1,
        le=200,
        description="Max number of postings to return.",
    )


def _normalize(
    posting: dict[str, Any],
    *,
    tenant: str,
    cluster: str,
) -> dict[str, Any]:
    external_path = posting.get("externalPath") or ""
    base = BASE_URL.format(tenant=tenant, cluster=cluster)
    url = f"{base}{external_path}" if external_path else ""
    return {
        "id": external_path,
        "title": posting.get("title", "") or "",
        "company": tenant,
        "location": posting.get("locationsText", "") or "",
        "url": url,
        "posted_at": posting.get("postedOn") or None,
        "jd_text": None,
    }


class Tool(BaseTool):
    """Query a Workday tenant for jobs by keyword/location (public, no auth)."""

    name: str = "workday_search"
    description: str = "Query a Workday tenant for jobs by keyword/location (public, no auth)."
    args_schema: Type[BaseModel] = WorkdayArgs

    category: str = "jobs"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> str:
        raise NotImplementedError("WorkdaySearchTool is async-only; use ainvoke.")

    async def _arun(
        self,
        tenant: str,
        site: str = "External",
        cluster: str = "wd1",
        query: str | None = None,
        location: str | None = None,
        limit: int = 25,
        **kwargs: Any,
    ) -> dict[str, Any]:
        url = WORKDAY_URL.format(tenant=tenant, cluster=cluster, site=site)

        applied_facets: dict[str, Any] = {}
        if location:
            applied_facets["locations"] = [location]

        body = {
            "appliedFacets": applied_facets,
            "limit": limit,
            "offset": 0,
            "searchText": query or "",
        }

        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(url, json=body)
        except httpx.HTTPError as exc:
            logger.warning("workday_search.http_error", tenant=tenant, error=str(exc))
            return {
                "jobs": [],
                "count": 0,
                "source": "workday",
                "error": f"http_error: {exc}",
            }

        if resp.status_code == 404:
            return {
                "jobs": [],
                "count": 0,
                "source": "workday",
                "error": "tenant_not_found",
            }
        if resp.status_code != 200:
            return {
                "jobs": [],
                "count": 0,
                "source": "workday",
                "error": f"http_{resp.status_code}",
            }

        try:
            payload = resp.json()
        except ValueError:
            return {
                "jobs": [],
                "count": 0,
                "source": "workday",
                "error": "bad_response",
            }

        if not isinstance(payload, dict):
            return {
                "jobs": [],
                "count": 0,
                "source": "workday",
                "error": "bad_response",
            }

        postings = payload.get("jobPostings") or []
        if not isinstance(postings, list):
            postings = []

        jobs: list[dict[str, Any]] = []
        for posting in postings:
            if not isinstance(posting, dict):
                continue
            jobs.append(_normalize(posting, tenant=tenant, cluster=cluster))
            if len(jobs) >= limit:
                break

        logger.info(
            "workday_search.done",
            tenant=tenant,
            site=site,
            cluster=cluster,
            returned=len(jobs),
            query=query,
            location=location,
        )
        return {
            "jobs": jobs,
            "count": len(jobs),
            "source": "workday",
        }
