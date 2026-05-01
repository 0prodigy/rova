"""
products/career_ops/sources/url_paste — fetch JDs from pasted URLs.

Functional source. SourceQuery.raw_url is a newline-separated list of
URLs OR a single URL; we fetch each via Crawl4AI and emit one JobPosting
per URL. Title/company are extracted from <title> / OG meta when the
page exposes them; otherwise fall back to URL-derived defaults.
"""

from __future__ import annotations

import hashlib
import re
from datetime import datetime, timezone
from urllib.parse import urlparse

import structlog
from bs4 import BeautifulSoup
from crawl4ai import AsyncWebCrawler, BrowserConfig, CacheMode, CrawlerRunConfig

from products.career_ops.sources.types import JobPosting, SourceError, SourceQuery

logger = structlog.get_logger(__name__)


def _split_urls(raw: str) -> list[str]:
    parts = [p.strip() for p in re.split(r"[\s,]+", raw or "") if p.strip()]
    return [p for p in parts if p.startswith(("http://", "https://"))]


def _extract_title_company(html: str, url: str) -> tuple[str, str]:
    if not html:
        return _fallback_title(url), _fallback_company(url)
    soup = BeautifulSoup(html, "html.parser")
    title = None
    if soup.title and soup.title.string:
        title = soup.title.string.strip()
    og_site = soup.find("meta", attrs={"property": "og:site_name"})
    company = og_site["content"].strip() if og_site and og_site.get("content") else None
    if title and " at " in title:
        # "Software Engineer at Acme — Greenhouse" pattern
        head, _, tail = title.partition(" at ")
        if not company:
            company = tail.split("—")[0].split("|")[0].strip()
        title = head.strip()
    if not title:
        title = _fallback_title(url)
    if not company:
        company = _fallback_company(url)
    return title[:200], company[:200]


def _fallback_title(url: str) -> str:
    return url.rsplit("/", 1)[-1].replace("-", " ").replace("_", " ").title() or "Job"


def _fallback_company(url: str) -> str:
    host = urlparse(url).netloc.lower()
    return host.replace("www.", "").split(".")[0].title()


def _hash_id(url: str) -> str:
    return hashlib.sha1(url.encode("utf-8")).hexdigest()[:16]


async def fetch(query: SourceQuery) -> list[JobPosting]:
    if not query.raw_url:
        raise SourceError(
            "url_paste requires SourceQuery.raw_url",
            kind="schema_mismatch",
            retryable=False,
        )

    urls = _split_urls(query.raw_url)
    if not urls:
        raise SourceError(
            "url_paste: no http(s) URLs found in raw_url",
            kind="schema_mismatch",
            retryable=False,
        )

    out: list[JobPosting] = []
    browser_cfg = BrowserConfig(headless=True, verbose=False)
    run_cfg = CrawlerRunConfig(
        cache_mode=CacheMode.BYPASS,
        page_timeout=30_000,
        word_count_threshold=10,
    )

    async with AsyncWebCrawler(config=browser_cfg) as crawler:
        for url in urls[: query.limit]:
            try:
                result = await crawler.arun(url=url, config=run_cfg)
            except Exception as exc:  # noqa: BLE001
                logger.warning("url_paste.fetch_failed", url=url, error=str(exc))
                continue
            if not getattr(result, "success", False):
                logger.warning("url_paste.unsuccessful", url=url)
                continue
            html = (
                getattr(result, "cleaned_html", None)
                or getattr(result, "html", "")
                or ""
            )
            md_obj = getattr(result, "markdown", None)
            if md_obj is None:
                description_md = ""
            elif isinstance(md_obj, str):
                description_md = md_obj
            else:
                description_md = (
                    getattr(md_obj, "raw_markdown", None)
                    or getattr(md_obj, "fit_markdown", None)
                    or str(md_obj)
                )
            title, company = _extract_title_company(html, url)
            out.append(
                JobPosting(
                    source_slug="url_paste",
                    external_id=_hash_id(url),
                    title=title,
                    company=company,
                    location=query.location,
                    url=url,
                    description_md=description_md[:30_000],
                    posted_at=datetime.now(timezone.utc),
                    raw={"status_code": getattr(result, "status_code", None)},
                )
            )
    return out
