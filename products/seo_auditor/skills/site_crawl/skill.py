"""
products/seo-auditor — site-crawl skill.

Phase 0 Slice 0b: BFS crawl bounded to the start URL's host. One row per page
lands in <ext_schema>.pages, linked to a single <ext_schema>.audits row.

Phase 1 Slice 1b: migrated off rova_agent.db direct imports. DB access flows
through system.db helpers; the schema is interpolated from PRODUCT.ext_schema
via the `{schema}` placeholder.
"""

from __future__ import annotations

import re
from collections import deque
from typing import Any
from urllib.parse import urldefrag, urlparse

import structlog
from bs4 import BeautifulSoup
from crawl4ai import AsyncWebCrawler, BrowserConfig, CacheMode, CrawlerRunConfig

from products.seo_auditor.product import PRODUCT
from system.db import acquire, fetchval

logger = structlog.get_logger(__name__)


def _normalize(url: str) -> str:
    """Strip fragments and trailing slashes for de-dup."""
    no_frag, _ = urldefrag(url)
    if no_frag.endswith("/") and len(urlparse(no_frag).path) > 1:
        no_frag = no_frag[:-1]
    return no_frag


def _same_host(a: str, b: str) -> bool:
    return urlparse(a).netloc.lower() == urlparse(b).netloc.lower()


def _extract_meta(html: str) -> tuple[str | None, str | None, str | None]:
    """Pull (title, meta_description, first_h1) from raw HTML."""
    if not html:
        return None, None, None
    soup = BeautifulSoup(html, "html.parser")
    title = soup.title.string.strip() if soup.title and soup.title.string else None
    meta_desc = None
    md_tag = soup.find("meta", attrs={"name": re.compile(r"^description$", re.I)})
    if md_tag and md_tag.get("content"):
        meta_desc = md_tag["content"].strip()
    h1_tag = soup.find("h1")
    h1 = h1_tag.get_text(strip=True) if h1_tag else None
    return title, meta_desc, h1


def _word_count(markdown: str | None) -> int:
    if not markdown:
        return 0
    return len(re.findall(r"\w+", markdown))


async def run(inputs: dict[str, Any]) -> dict[str, Any]:
    """
    Args:
      inputs.start_url:  origin URL (required)
      inputs.max_pages:  hard cap on pages fetched (default 10, max 200)
      inputs.user_id:    REQUIRED — public.profiles.id of the caller.
                         Slice 2b removed the dev-user fallback; runs
                         without a user_id are rejected.

    Returns:
      {"audit_id": str, "pages_crawled": int}
    """
    start_url = inputs["start_url"]
    user_id = inputs.get("user_id")
    if not user_id:
        raise ValueError(
            "site-crawl requires inputs.user_id (multi-tenant; "
            "no dev-user fallback after Slice 2b)."
        )
    max_pages = int(inputs.get("max_pages", 10))
    if max_pages < 1:
        max_pages = 1
    if max_pages > 200:
        max_pages = 200

    # Open audit row.
    audit_id = await fetchval(
        PRODUCT,
        """
        INSERT INTO {schema}.audits (start_url, max_pages, status, user_id)
        VALUES ($1, $2, 'running', $3::uuid)
        RETURNING id
        """,
        start_url,
        max_pages,
        user_id,
    )
    logger.info("site_crawl.audit_opened", audit_id=str(audit_id), start_url=start_url)

    pages_crawled = 0
    error: str | None = None

    browser_cfg = BrowserConfig(headless=True, verbose=False)
    run_cfg = CrawlerRunConfig(
        cache_mode=CacheMode.BYPASS,
        page_timeout=30_000,  # ms
        word_count_threshold=10,
    )

    seen: set[str] = set()
    queue: deque[str] = deque([_normalize(start_url)])
    seen.add(_normalize(start_url))

    try:
        async with AsyncWebCrawler(config=browser_cfg) as crawler:
            while queue and pages_crawled < max_pages:
                url = queue.popleft()
                try:
                    result = await crawler.arun(url=url, config=run_cfg)
                except Exception as exc:  # noqa: BLE001
                    logger.warning("site_crawl.fetch_failed", url=url, error=str(exc))
                    continue

                if not getattr(result, "success", False):
                    logger.warning(
                        "site_crawl.unsuccessful",
                        url=url,
                        error=getattr(result, "error_message", None),
                    )
                    continue

                html = getattr(result, "cleaned_html", None) or getattr(result, "html", "") or ""
                title, meta_desc, h1 = _extract_meta(html)

                # markdown: 0.7.x exposes a .markdown property; fall back gracefully.
                md_obj = getattr(result, "markdown", None)
                if md_obj is None:
                    markdown_text = ""
                elif isinstance(md_obj, str):
                    markdown_text = md_obj
                else:
                    # MarkdownGenerationResult-like object
                    markdown_text = (
                        getattr(md_obj, "raw_markdown", None)
                        or getattr(md_obj, "fit_markdown", None)
                        or str(md_obj)
                    )

                async with acquire(PRODUCT) as conn:
                    await conn.execute(
                        f"""
                        INSERT INTO {PRODUCT.ext_schema}.pages
                          (audit_id, url, status_code, title, meta_description,
                           h1, word_count, markdown)
                        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                        """,
                        audit_id,
                        url,
                        getattr(result, "status_code", None),
                        title,
                        meta_desc,
                        h1,
                        _word_count(markdown_text),
                        markdown_text,
                    )
                pages_crawled += 1
                logger.info(
                    "site_crawl.page_stored",
                    audit_id=str(audit_id),
                    url=url,
                    status=getattr(result, "status_code", None),
                    title=title,
                    pages_so_far=pages_crawled,
                )

                # Enqueue same-host internal links.
                links = getattr(result, "links", None) or {}
                internal = links.get("internal", []) if isinstance(links, dict) else []
                for link in internal:
                    href = link.get("href") if isinstance(link, dict) else str(link)
                    if not href:
                        continue
                    norm = _normalize(href)
                    if not norm.startswith(("http://", "https://")):
                        continue
                    if not _same_host(norm, start_url):
                        continue
                    if norm in seen:
                        continue
                    seen.add(norm)
                    queue.append(norm)

        async with acquire(PRODUCT) as conn:
            await conn.execute(
                f"""
                UPDATE {PRODUCT.ext_schema}.audits
                   SET status = 'done', completed_at = now()
                 WHERE id = $1
                """,
                audit_id,
            )
    except Exception as exc:  # noqa: BLE001
        error = str(exc)
        logger.exception("site_crawl.failed", audit_id=str(audit_id))
        async with acquire(PRODUCT) as conn:
            await conn.execute(
                f"""
                UPDATE {PRODUCT.ext_schema}.audits
                   SET status = 'failed', completed_at = now(), error = $2
                 WHERE id = $1
                """,
                audit_id,
                error,
            )
        raise

    return {"audit_id": str(audit_id), "pages_crawled": pages_crawled}
