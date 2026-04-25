# T-P1v3-B3-web-rewrite — Progress

## What changed

### New files
- `rova-agent/src/rova_agent/tools/web/__init__.py` — `get_web_tools()` factory (~175 lines)
  - `_LazyPlaywrightTool`: `BaseTool` proxy that defers browser resolution to first `_arun()` call
  - `_playwright_metadata()`: reads tool names/descriptions from Pydantic `model_fields` without starting a browser
  - `_build_ddg_tool()`: `DuckDuckGoSearchResults(num_results=10)`
  - `_build_tavily_tool()`: `TavilySearchResults(...)` when `TAVILY_API_KEY` set, `None` otherwise
  - `_build_fetch_tool()`: `RequestsGetTool` + `TextRequestsWrapper` (SSRF note per ADR-022)
  - `_build_playwright_tools()`: 7 `_LazyPlaywrightTool` instances (ClickTool...CurrentWebPageTool)

- `rova-agent/src/rova_agent/tools/web/browser_singleton.py` — Playwright browser singleton (~65 lines)
  - Mutex-guarded double-checked locking via `asyncio.Lock`
  - Supports `PLAYWRIGHT_REMOTE_URL` env var for Docker sidecar
  - `close_browser()` is idempotent (safe to call repeatedly)

- `rova-agent/tests/tools/test_b3.py` — 13 tests covering all B3 tools

- `scripts/smoke-b3-tools.sh` — smoke test (DDG search, HTTP fetch, Playwright browse, TOOLS registration)

- `supabase/migrations/20260425130000_029_register_b3_web_tools.sql` — 10 rows in `tool_registry`
  (tavily row has `disabled_at = now()`; runtime re-enables when `TAVILY_API_KEY` is set)

### Modified files
- `rova-agent/src/rova_agent/tools/__init__.py` — added `from rova_agent.tools.web import get_web_tools`
  and `*get_web_tools()` splice into TOOLS list; `"get_web_tools"` added to `__all__`
- `rova-agent/src/rova_agent/main.py` — added browser shutdown in FastAPI lifespan after `yield`
- `rova-agent/pyproject.toml` — added `langchain-community`, `ddgs`, `duckduckgo-search`,
  `playwright`, `beautifulsoup4` to dependencies; registered `requires_browser` pytest marker
- `scripts/run-user-flow.sh` — added step 11b calling `smoke-b3-tools.sh` (ADR-030 hard rule)

### TOOLS count
Before B3: 8 (3 hitl + 5 git).  After B3: 17 (8 + 1 DDG + 1 requests_get + 7 playwright).
Total new Rova glue code: ~175 + ~65 = ~240 lines (proxy pattern kept it thin).

## How to run the E2E

```bash
# Smoke test (live network):
bash /Users/prodigy/prodigy/social-agent/scripts/smoke-b3-tools.sh

# Offline variant:
OFFLINE=1 bash /Users/prodigy/prodigy/social-agent/scripts/smoke-b3-tools.sh

# Unit tests (no browser required):
cd /Users/prodigy/prodigy/social-agent/rova-agent
uv run pytest tests/tools/test_b3.py -v

# Full test suite:
uv run pytest -q

# Full user flow:
bash /Users/prodigy/prodigy/social-agent/scripts/run-user-flow.sh
```

## Contract deviation (planner must approve if not already)

The brief specified using `langchain_community.tools.playwright.utils.create_async_playwright_browser`
to create the browser instance. This was not used for the following reason:

`create_async_playwright_browser` calls `asyncio.get_event_loop().run_until_complete(coro)` internally,
which raises `RuntimeError: This event loop is already running` when called from inside an async
context (FastAPI lifespan, pytest-asyncio test). Using `playwright.async_api` directly:
```python
pw = await async_playwright().start()
browser = await pw.chromium.launch(headless=True)
```
avoids this problem entirely. The resulting `AsyncBrowser` object is identical and is passed to
`PlayWrightBrowserToolkit.from_browser(async_browser=browser)` exactly as intended.

## Pre-existing test failure (not introduced by B3)

`tests/test_smoke_goal.py::test_health_endpoint` fails with:
```
pydantic_core.ValidationError: INNGEST_SIGNING_KEY must be a 64-character hex string
```
This failure is present on main before this branch. The test uses `test-inngest-signing-key` which
no longer passes the stricter validator added in a prior ticket. B3 did not modify `Settings`,
`main.py` lifespan settings loading, or `test_smoke_goal.py`. Full suite: 65 passed, 1 pre-existing
failed, 2 warnings.

## Known limitations

1. `_LazyPlaywrightTool._arun()` rebuilds the `PlayWrightBrowserToolkit` on every invocation
   (toolkit creation is cheap — it wraps existing browser pages, not a new browser launch).
2. Tavily's `tool_registry` row is inserted with `disabled_at = now()` — the runtime must flip
   `disabled_at = NULL` when it detects `TAVILY_API_KEY` is present. This is cosmetic; the Python
   `get_web_tools()` factory already gates on the env var at runtime.
3. `playwright install chromium` must be run once on the host (or in Docker image) for the
   browser binary to be available. The CI/CD image build handles this; local devs run it manually.
