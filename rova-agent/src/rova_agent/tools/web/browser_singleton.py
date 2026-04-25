"""
rova_agent.tools.web.browser_singleton — Async Playwright browser singleton.

Holds a single AsyncBrowser instance across the lifetime of the process.
Lazy-initialised on first call to get_browser(); closed via close_browser()
called from FastAPI lifespan on shutdown.

Remote browser support: if PLAYWRIGHT_REMOTE_URL env var is set, the browser
connects to that endpoint instead of launching a local Chromium process.
This is useful in Docker environments where Playwright browsers are pre-installed
in a sidecar.

Usage:
    browser = await get_browser()   # returns AsyncBrowser (lazy init)
    await close_browser()           # call in FastAPI lifespan cleanup
"""

from __future__ import annotations

import asyncio
import os
from typing import Optional

import structlog

logger = structlog.get_logger(__name__)

_browser: Optional[object] = None  # playwright async Browser instance
_lock: asyncio.Lock | None = None


def _get_lock() -> asyncio.Lock:
    global _lock
    if _lock is None:
        _lock = asyncio.Lock()
    return _lock


async def get_browser():
    """Return the singleton AsyncBrowser, creating it on first call.

    Uses playwright.async_api directly to avoid langchain's sync run_until_complete
    wrapper which fails inside running async contexts.

    Raises ImportError if playwright is not installed.
    """
    global _browser
    if _browser is not None:
        return _browser

    async with _get_lock():
        # Double-checked locking
        if _browser is not None:
            return _browser

        from playwright.async_api import async_playwright

        remote_url = os.environ.get("PLAYWRIGHT_REMOTE_URL", "").strip()
        if remote_url:
            logger.info("browser_singleton.connecting_remote", url=remote_url)
            pw = await async_playwright().start()
            _browser = await pw.chromium.connect(remote_url)
            logger.info("browser_singleton.connected_remote")
        else:
            logger.info("browser_singleton.launching_local")
            pw = await async_playwright().start()
            _browser = await pw.chromium.launch(headless=True)
            logger.info("browser_singleton.launched_local")

        return _browser


async def close_browser() -> None:
    """Close the singleton browser if it is open. Safe to call multiple times."""
    global _browser
    if _browser is None:
        return
    try:
        await _browser.close()  # type: ignore[union-attr]
        logger.info("browser_singleton.closed")
    except Exception as exc:
        logger.warning("browser_singleton.close_failed", error=str(exc))
    finally:
        _browser = None
