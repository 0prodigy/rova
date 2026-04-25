"""
rova_agent.tools.web — Web search, fetch, and browse tools.

Thin wrappers around LangChain community prebuilts:
  - DuckDuckGoSearchResults   (search, always available)
  - TavilySearchResults       (search, optional — requires TAVILY_API_KEY)
  - RequestsGetTool           (fetch, always available)
  - PlayWrightBrowserToolkit  (browse, 7 tools — lazy-init on first use)

Public API:
    get_web_tools() -> list[BaseTool]

Browser lifecycle:
    The async Playwright browser is lazy-initialised via browser_singleton.get_browser()
    on the first invocation of a Playwright tool. FastAPI lifespan calls
    browser_singleton.close_browser() on shutdown. The singleton is safe across
    concurrent requests because initialisation is mutex-guarded.

Source attribution (PRINCIPLES.md §4 OSS registry):
  - langchain-ai/langchain — community integrations (MIT)
  - microsoft/playwright-python — browser automation (Apache-2.0)
  - deedy5/duckduckgo-search — DDG wrapper (MIT)
"""

from __future__ import annotations

import os
from typing import Any

import structlog
from langchain_core.tools import BaseTool

logger = structlog.get_logger(__name__)


# ---------------------------------------------------------------------------
# Lazy Playwright proxy tool
# ---------------------------------------------------------------------------

class _LazyPlaywrightTool(BaseTool):
    """
    Proxy that resolves the real Playwright tool on first async call.

    The browser is obtained from browser_singleton.get_browser() at call time,
    avoiding any event-loop requirement at import / module-load time.
    """

    name: str
    description: str

    def _run(self, *args: Any, **kwargs: Any) -> Any:  # type: ignore[override]
        raise NotImplementedError(
            f"{self.name} is async-only. Use ainvoke() or arun()."
        )

    async def _arun(self, *args: Any, **kwargs: Any) -> Any:  # type: ignore[override]
        from rova_agent.tools.web.browser_singleton import get_browser
        from langchain_community.agent_toolkits import PlayWrightBrowserToolkit

        browser = await get_browser()
        toolkit = PlayWrightBrowserToolkit.from_browser(async_browser=browser)
        real_tools = {t.name: t for t in toolkit.get_tools()}
        real = real_tools.get(self.name)
        if real is None:
            return f"Error: tool '{self.name}' not found in PlayWright toolkit"
        return await real._arun(*args, **kwargs)


# ---------------------------------------------------------------------------
# Playwright tool metadata — read class-level defaults without creating browser
# ---------------------------------------------------------------------------

def _playwright_metadata() -> list[tuple[str, str]]:
    """Return [(tool_name, description)] for each Playwright tool."""
    from langchain_community.tools.playwright import (
        ClickTool,
        NavigateTool,
        NavigateBackTool,
        ExtractTextTool,
        ExtractHyperlinksTool,
        GetElementsTool,
        CurrentWebPageTool,
    )

    classes = [
        ClickTool,
        NavigateTool,
        NavigateBackTool,
        ExtractTextTool,
        ExtractHyperlinksTool,
        GetElementsTool,
        CurrentWebPageTool,
    ]
    return [
        (cls.model_fields["name"].default, cls.model_fields["description"].default)
        for cls in classes
    ]


# ---------------------------------------------------------------------------
# 1. Web search — DuckDuckGo (always available)
# ---------------------------------------------------------------------------

def _build_ddg_tool() -> BaseTool:
    from langchain_community.tools import DuckDuckGoSearchResults

    return DuckDuckGoSearchResults(num_results=10)


# ---------------------------------------------------------------------------
# 2. Web search — Tavily (optional; only when TAVILY_API_KEY is set)
# ---------------------------------------------------------------------------

def _build_tavily_tool() -> BaseTool | None:
    api_key = os.environ.get("TAVILY_API_KEY", "").strip()
    if not api_key:
        return None
    try:
        from langchain_community.tools.tavily_search import TavilySearchResults

        return TavilySearchResults(max_results=10, tavily_api_key=api_key)
    except Exception as exc:
        logger.warning("web_tools.tavily_init_failed", error=str(exc))
        return None


# ---------------------------------------------------------------------------
# 3. Web fetch — RequestsGetTool (always available)
# ---------------------------------------------------------------------------

def _build_fetch_tool() -> BaseTool:
    from langchain_community.tools.requests.tool import RequestsGetTool
    from langchain_community.utilities.requests import TextRequestsWrapper

    return RequestsGetTool(
        requests_wrapper=TextRequestsWrapper(
            headers={"User-Agent": "Mozilla/5.0 (compatible; RovaAgent/1.0)"}
        ),
        # acknowledged: SSRF risk accepted behind Envoy egress allow-list (ADR-022)
        allow_dangerous_requests=True,
    )


# ---------------------------------------------------------------------------
# 4. Web browse — PlayWright toolkit (lazy browser, 7 tools)
# ---------------------------------------------------------------------------

def _build_playwright_tools() -> list[BaseTool]:
    """
    Build lazy Playwright proxy tools without creating a browser at startup.

    Returns an empty list (with a warning) if Playwright is not installed.
    """
    try:
        meta = _playwright_metadata()
    except ImportError as exc:
        logger.warning("web_tools.playwright_unavailable", error=str(exc))
        return []

    tools: list[BaseTool] = []
    for tool_name, description in meta:
        t = _LazyPlaywrightTool(name=tool_name, description=description)
        tools.append(t)

    logger.info(
        "web_tools.playwright_tools_registered",
        count=len(tools),
        names=[t.name for t in tools],
    )
    return tools


# ---------------------------------------------------------------------------
# Public factory
# ---------------------------------------------------------------------------

def get_web_tools() -> list[BaseTool]:
    """
    Return the assembled list of web tools for inclusion in TOOLS.

    Always present (minimum 9 tools):
      - duckduckgo_results_json  (1 search tool)
      - requests_get             (1 fetch tool)
      - 7 lazy Playwright tools  (browse)

    Optional (when API key set):
      - tavily_search_results_json  (TAVILY_API_KEY)
    """
    tools: list[BaseTool] = []

    # Search — DDG
    tools.append(_build_ddg_tool())
    logger.info("web_tools.ddg_registered")

    # Search — Tavily (optional)
    tavily = _build_tavily_tool()
    if tavily is not None:
        tools.append(tavily)
        logger.info("web_tools.tavily_registered")

    # Fetch
    tools.append(_build_fetch_tool())
    logger.info("web_tools.fetch_registered")

    # Browse (7 playwright lazy tools)
    playwright_tools = _build_playwright_tools()
    tools.extend(playwright_tools)

    logger.info(
        "web_tools.all_registered",
        total=len(tools),
        names=[t.name for t in tools],
    )
    return tools


__all__ = ["get_web_tools"]
