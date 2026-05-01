"""
rova_agent.tools.registry.portals_scan — generic portal-scan adapter.

Reads `companies` rows from Postgres (seeded by Supabase migration 036) and
dispatches each row to the correct ATS-specific tool:

    greenhouse_token IS NOT NULL  → greenhouse_search
    lever_slug       IS NOT NULL  → lever_search
    workday_tenant   IS NOT NULL  → workday_search

Companies whose career_url is on Ashby/Workable/bespoke portals are skipped
for now (those scanners are deferred to P5 — TODO is documented in tools/web).

Returns a flat list of normalized job postings (one record per role) along
with per-company status so the caller can persist into the global `jobs`
table and then trigger profile_match → match_scores.

Concurrency is bounded by `max_concurrency` to keep external API pressure
low. Each company-level adapter is failure-isolated: if one company errors
the rest still complete.
"""

from __future__ import annotations

import asyncio
import os
from typing import Any, Type

import asyncpg
import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

from rova_agent.tools.registry.greenhouse_search import Tool as GreenhouseTool
from rova_agent.tools.registry.lever_search import Tool as LeverTool
from rova_agent.tools.registry.workday_search import Tool as WorkdayTool

logger = structlog.get_logger(__name__)

_DEFAULT_MAX_CONCURRENCY = 4
_DEFAULT_PER_COMPANY_LIMIT = 25


class PortalsScanArgs(BaseModel):
    """Validated arguments for portals_scan."""

    archetype: str | None = Field(
        default=None,
        description="If set, filter companies.archetype = $1 (e.g. 'ai-lab').",
    )
    query: str | None = Field(
        default=None,
        description="Optional title/JD substring filter, applied per ATS.",
    )
    location: str | None = Field(
        default=None,
        description="Optional location substring filter, applied per ATS.",
    )
    per_company_limit: int = Field(
        default=_DEFAULT_PER_COMPANY_LIMIT,
        ge=1,
        le=100,
        description="Max postings to keep per company.",
    )
    max_concurrency: int = Field(
        default=_DEFAULT_MAX_CONCURRENCY,
        ge=1,
        le=16,
        description="Max in-flight ATS calls.",
    )


async def _load_companies(archetype: str | None) -> list[dict[str, Any]]:
    dsn = os.environ.get("SUPABASE_DATABASE_URL")
    if not dsn:
        # Without a DB the tool is a no-op rather than a hard error — surfaces
        # in the run's observation so the agent can recover.
        logger.warning("portals_scan.no_supabase_database_url")
        return []
    conn = await asyncpg.connect(dsn)
    try:
        if archetype:
            rows = await conn.fetch(
                """
                SELECT id, name, archetype, greenhouse_token, lever_slug, workday_tenant, career_url
                FROM public.companies
                WHERE enabled = true AND archetype = $1
                """,
                archetype,
            )
        else:
            rows = await conn.fetch(
                """
                SELECT id, name, archetype, greenhouse_token, lever_slug, workday_tenant, career_url
                FROM public.companies
                WHERE enabled = true
                """,
            )
    finally:
        await conn.close()
    return [dict(r) for r in rows]


async def _scan_one(
    company: dict[str, Any],
    query: str | None,
    location: str | None,
    limit: int,
) -> dict[str, Any]:
    name = company.get("name") or "?"
    try:
        if company.get("greenhouse_token"):
            tool = GreenhouseTool()
            result = await tool._arun(
                board_token=company["greenhouse_token"],
                query=query,
                location=location,
                limit=limit,
            )
            return {"company": name, "company_id": company["id"], **result}
        if company.get("lever_slug"):
            tool = LeverTool()
            result = await tool._arun(
                company=company["lever_slug"],
                query=query,
                location=location,
                limit=limit,
            )
            return {"company": name, "company_id": company["id"], **result}
        if company.get("workday_tenant"):
            tool = WorkdayTool()
            result = await tool._arun(
                tenant=company["workday_tenant"],
                query=query,
                location=location,
                limit=limit,
            )
            return {"company": name, "company_id": company["id"], **result}
        # Ashby / Workable / bespoke — skipped (P5).
        return {
            "company": name,
            "company_id": company["id"],
            "jobs": [],
            "count": 0,
            "source": "skipped",
            "error": "no_ats_adapter",
        }
    except Exception as exc:  # pragma: no cover — outermost guard
        logger.warning("portals_scan.company_failed", company=name, error=str(exc))
        return {
            "company": name,
            "company_id": company.get("id"),
            "jobs": [],
            "count": 0,
            "source": "error",
            "error": f"{type(exc).__name__}:{exc}",
        }


class Tool(BaseTool):
    """Scan curated company portals via per-ATS adapters."""

    name: str = "portals_scan"
    description: str = (
        "Iterate the seeded `companies` registry and dispatch each row to "
        "greenhouse_search, lever_search, or workday_search. Returns a flat "
        "per-company result with normalized postings."
    )
    args_schema: Type[BaseModel] = PortalsScanArgs

    category: str = "jobs"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> Any:  # type: ignore[override]
        raise NotImplementedError("portals_scan is async-only; call via ainvoke().")

    async def _arun(
        self,
        archetype: str | None = None,
        query: str | None = None,
        location: str | None = None,
        per_company_limit: int = _DEFAULT_PER_COMPANY_LIMIT,
        max_concurrency: int = _DEFAULT_MAX_CONCURRENCY,
        **kwargs: Any,
    ) -> dict:
        companies = await _load_companies(archetype)
        if not companies:
            return {
                "results": [],
                "company_count": 0,
                "total_jobs": 0,
                "source": "portals_scan",
                "error": "no_companies",
            }

        sem = asyncio.Semaphore(max_concurrency)

        async def _bounded(c: dict[str, Any]) -> dict[str, Any]:
            async with sem:
                return await _scan_one(c, query, location, per_company_limit)

        results = await asyncio.gather(*[_bounded(c) for c in companies])
        total = sum(r.get("count", 0) for r in results)
        logger.info(
            "portals_scan.done",
            companies=len(companies),
            total_jobs=total,
            archetype=archetype,
        )
        return {
            "results": results,
            "company_count": len(companies),
            "total_jobs": total,
            "source": "portals_scan",
        }


__all__ = ["Tool", "PortalsScanArgs"]
