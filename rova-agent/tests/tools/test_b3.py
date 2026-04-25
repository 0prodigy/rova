"""
tests/tools/test_b3.py — B3 web tools: search, fetch, browse.

Test categories:
  1. Web search — DuckDuckGoSearchResults is a BaseTool (no live call)
  2. Web fetch  — RequestsGetTool is a BaseTool (no live call)
  3. Playwright tools — 7 lazy proxies are BaseTools (no browser required)
  4. All B3 tools are registered in the TOOLS list
  5. get_web_tools() returns >= 9 tools
  6. TOOLS count increases by >= 9 vs baseline (8 hitl+git tools)

Browser-dependent tests are marked @pytest.mark.requires_browser and are
skipped automatically when playwright is not installed.
"""

from __future__ import annotations

import pytest
from langchain_core.tools import BaseTool


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _browser_available() -> bool:
    """Return True if playwright is importable."""
    try:
        import playwright  # noqa: F401

        return True
    except ImportError:
        return False


requires_browser = pytest.mark.skipif(
    not _browser_available(),
    reason="playwright not installed; skipping browser tests",
)


# ---------------------------------------------------------------------------
# 1. Web search — DDG
# ---------------------------------------------------------------------------


def test_ddg_tool_is_base_tool():
    """DuckDuckGoSearchResults must be a BaseTool instance."""
    from langchain_community.tools import DuckDuckGoSearchResults

    tool = DuckDuckGoSearchResults(num_results=10)
    assert isinstance(tool, BaseTool), f"Expected BaseTool, got {type(tool)}"
    assert tool.name  # non-empty name


def test_ddg_tool_in_get_web_tools():
    """get_web_tools() must include a DDG search tool."""
    from rova_agent.tools.web import get_web_tools

    tools = get_web_tools()
    names = {t.name for t in tools}
    # DuckDuckGoSearchResults defaults to name 'duckduckgo_results_json'
    assert "duckduckgo_results_json" in names, f"DDG tool missing from: {names}"


# ---------------------------------------------------------------------------
# 2. Web fetch — RequestsGetTool
# ---------------------------------------------------------------------------


def test_fetch_tool_is_base_tool():
    """RequestsGetTool must be a BaseTool instance."""
    from langchain_community.tools.requests.tool import RequestsGetTool
    from langchain_community.utilities.requests import TextRequestsWrapper

    tool = RequestsGetTool(
        requests_wrapper=TextRequestsWrapper(
            headers={"User-Agent": "Mozilla/5.0 (compatible; RovaAgent/1.0)"}
        ),
        allow_dangerous_requests=True,
    )
    assert isinstance(tool, BaseTool), f"Expected BaseTool, got {type(tool)}"
    assert tool.name == "requests_get"


def test_fetch_tool_in_get_web_tools():
    """get_web_tools() must include the requests_get fetch tool."""
    from rova_agent.tools.web import get_web_tools

    tools = get_web_tools()
    names = {t.name for t in tools}
    assert "requests_get" in names, f"requests_get missing from: {names}"


# ---------------------------------------------------------------------------
# 3. Playwright tools — lazy proxies
# ---------------------------------------------------------------------------

PLAYWRIGHT_TOOL_NAMES = {
    "click_element",
    "navigate_browser",
    "previous_webpage",
    "extract_text",
    "extract_hyperlinks",
    "get_elements",
    "current_webpage",
}


def test_playwright_tools_are_base_tools():
    """
    All 7 Playwright proxy tools must be BaseTool instances.

    This test does NOT create a browser — it only checks the proxy objects.
    """
    from rova_agent.tools.web import get_web_tools

    tools = get_web_tools()
    playwright_tools = {t.name: t for t in tools if t.name in PLAYWRIGHT_TOOL_NAMES}

    missing = PLAYWRIGHT_TOOL_NAMES - set(playwright_tools.keys())
    assert not missing, f"Missing Playwright tools: {missing}"

    for name, tool in playwright_tools.items():
        assert isinstance(tool, BaseTool), (
            f"Playwright tool '{name}' is not a BaseTool: {type(tool)}"
        )


@requires_browser
@pytest.mark.asyncio
async def test_playwright_navigate_and_extract():
    """
    Live Playwright test: navigate to example.com and extract its title text.

    Skipped if playwright is not installed.
    Marked requires_browser.
    """
    from rova_agent.tools.web.browser_singleton import close_browser, get_browser
    from langchain_community.agent_toolkits import PlayWrightBrowserToolkit

    browser = await get_browser()
    try:
        toolkit = PlayWrightBrowserToolkit.from_browser(async_browser=browser)
        tool_map = {t.name: t for t in toolkit.get_tools()}

        navigate = tool_map["navigate_browser"]
        extract = tool_map["extract_text"]

        await navigate._arun(url="https://example.com")
        text = await extract._arun()

        assert isinstance(text, str), f"Expected str, got {type(text)}"
        assert len(text) > 10, "Extracted text too short"
        # example.com always contains "Example Domain"
        assert "Example Domain" in text, f"Expected 'Example Domain' in text: {text[:200]}"
    finally:
        await close_browser()


# ---------------------------------------------------------------------------
# 4. All B3 tools registered in TOOLS
# ---------------------------------------------------------------------------


def test_all_web_tools_in_global_tools():
    """All tools returned by get_web_tools() must be in the global TOOLS list."""
    from rova_agent.tools import TOOLS
    from rova_agent.tools.web import get_web_tools

    global_names = {t.name for t in TOOLS}
    web_tools = get_web_tools()

    for wt in web_tools:
        assert wt.name in global_names, (
            f"Web tool '{wt.name}' from get_web_tools() not found in TOOLS"
        )


def test_tools_count_increased_by_at_least_9():
    """TOOLS must have grown by at least 9 (1 search + 1 fetch + 7 playwright)."""
    from rova_agent.tools import TOOLS

    # Baseline before B3: 8 tools (3 hitl + 5 git)
    # After B3: at least 8 + 9 = 17
    assert len(TOOLS) >= 17, (
        f"Expected at least 17 tools after B3, got {len(TOOLS)}: "
        f"{[t.name for t in TOOLS]}"
    )


def test_all_tools_are_base_tool_instances():
    """Every tool in TOOLS (including B3 additions) must be a BaseTool."""
    from rova_agent.tools import TOOLS

    for tool in TOOLS:
        assert isinstance(tool, BaseTool), (
            f"Expected BaseTool, got {type(tool).__name__} for tool: {tool!r}"
        )


# ---------------------------------------------------------------------------
# 5. get_web_tools returns >= 9 tools
# ---------------------------------------------------------------------------


def test_get_web_tools_returns_at_least_9():
    """get_web_tools() must return at least 9 tools (1 DDG + 1 fetch + 7 playwright)."""
    from rova_agent.tools.web import get_web_tools

    tools = get_web_tools()
    assert isinstance(tools, list)
    assert len(tools) >= 9, (
        f"Expected >= 9 web tools, got {len(tools)}: {[t.name for t in tools]}"
    )
    for t in tools:
        assert isinstance(t, BaseTool), f"Non-BaseTool in web tools: {type(t)}"


# ---------------------------------------------------------------------------
# 6. Tavily — conditional registration
# ---------------------------------------------------------------------------


def test_tavily_registered_when_api_key_set(monkeypatch):
    """If TAVILY_API_KEY is set and tavily package is available, tool is included."""
    monkeypatch.setenv("TAVILY_API_KEY", "test-key-12345")
    try:
        from langchain_community.tools.tavily_search import TavilySearchResults  # noqa: F401
        from rova_agent.tools.web import get_web_tools

        tools = get_web_tools()
        names = {t.name for t in tools}
        # TavilySearchResults from langchain-community uses name 'tavily_search_results_json'
        assert "tavily_search_results_json" in names, (
            f"Tavily tool missing when TAVILY_API_KEY set: {names}"
        )
    except ImportError:
        pytest.skip("tavily-python not installed; skipping Tavily registration test")


def test_tavily_not_registered_without_api_key(monkeypatch):
    """Without TAVILY_API_KEY, Tavily tool must NOT appear in web tools."""
    monkeypatch.delenv("TAVILY_API_KEY", raising=False)
    from rova_agent.tools.web import get_web_tools

    tools = get_web_tools()
    names = {t.name for t in tools}
    assert "tavily_search_results_json" not in names, (
        f"Tavily tool present without API key: {names}"
    )


# ---------------------------------------------------------------------------
# 7. Browser singleton — close is idempotent
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_close_browser_idempotent():
    """close_browser() should be safe to call when no browser is open."""
    from rova_agent.tools.web import browser_singleton

    # Reset singleton
    browser_singleton._browser = None

    # Multiple closes should not raise
    await browser_singleton.close_browser()
    await browser_singleton.close_browser()
