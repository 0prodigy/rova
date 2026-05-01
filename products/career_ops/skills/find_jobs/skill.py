"""
products/career_ops — find-jobs skill.

Phase 1 Slice 1c: discover the job-source plugins under
products/career_ops/sources/, run each against a SourceQuery, persist
results to ext_career_ops.jobs.

Skeleton sources raise SourceError(kind="not_implemented"); we log and
skip — the run survives.

For HOSTED_PAID Slice-1c, sources is opt-in via inputs.sources or by
default ALL discover()'d sources. Skeletons get filtered out by the
NotImplemented exception path; harmless if they're discovered.
"""

from __future__ import annotations

import json
from typing import Any

import structlog

from products.career_ops.product import PRODUCT
from products.career_ops.sources.types import SourceError, SourceQuery
from system.db import acquire
from system.plugins import discover, load

logger = structlog.get_logger(__name__)


async def run(inputs: dict[str, Any]) -> dict[str, Any]:
    """
    Args:
      inputs.run_id:              public.agent_runs.id
      inputs.user_id:              public.profiles.id
      inputs.career_ops_run_id:    ext_career_ops.runs.id
      inputs.keywords:             list[str]
      inputs.location?:            str
      inputs.seniority?:           str
      inputs.limit?:               int (default 25)
      inputs.sources?:             subset; default = discover()
      inputs.raw_url?:             for url_paste

    Returns:
      {"jobs_count": int, "per_source": {<slug>: <count>}}
    """
    career_ops_run_id = inputs["career_ops_run_id"]
    keywords = inputs.get("keywords") or []
    query = SourceQuery(
        keywords=keywords,
        location=inputs.get("location"),
        seniority=inputs.get("seniority"),
        limit=int(inputs.get("limit", 25)),
        raw_url=inputs.get("raw_url"),
    )

    requested = inputs.get("sources")
    available = discover(PRODUCT, "sources")
    sources = requested if requested else available
    sources = [s for s in sources if s in available]

    per_source: dict[str, int] = {}
    inserted_total = 0

    for slug in sources:
        try:
            mod = load(PRODUCT, "sources", slug)
        except Exception as exc:  # noqa: BLE001
            logger.warning("find_jobs.source_load_failed", slug=slug, error=str(exc))
            per_source[slug] = 0
            continue

        fetch_fn = getattr(mod, "fetch", None)
        if fetch_fn is None:
            logger.warning("find_jobs.source_no_fetch", slug=slug)
            per_source[slug] = 0
            continue

        try:
            postings = await fetch_fn(query)
        except SourceError as exc:
            logger.warning(
                "find_jobs.source_error",
                slug=slug,
                kind=exc.kind,
                retryable=exc.retryable,
                msg=str(exc),
            )
            per_source[slug] = 0
            continue
        except Exception as exc:  # noqa: BLE001
            logger.exception("find_jobs.source_unexpected", slug=slug)
            per_source[slug] = 0
            continue

        # Persist with ON CONFLICT DO NOTHING via the unique
        # (run_id, source_slug, external_id) index.
        inserted_here = 0
        async with acquire(PRODUCT) as conn:
            async with conn.transaction():
                for p in postings:
                    res = await conn.execute(
                        f"""
                        INSERT INTO {PRODUCT.ext_schema}.jobs
                          (run_id, source_slug, external_id, title, company,
                           location, url, description_md, posted_at, raw)
                        VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
                        ON CONFLICT (run_id, source_slug, external_id) DO NOTHING
                        """,
                        career_ops_run_id,
                        p.source_slug,
                        p.external_id,
                        p.title,
                        p.company,
                        p.location,
                        p.url,
                        p.description_md,
                        p.posted_at,
                        json.dumps(p.raw),
                    )
                    if res == "INSERT 0 1":
                        inserted_here += 1
        per_source[slug] = inserted_here
        inserted_total += inserted_here
        logger.info("find_jobs.source_done", slug=slug, inserted=inserted_here)

    return {"jobs_count": inserted_total, "per_source": per_source}
