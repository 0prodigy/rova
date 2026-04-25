# T-P1v3-B3-web-rewrite — Done Criteria

Ticket: Wave B3 REWRITE — web search, fetch, browse tools (thin wrappers around LangChain community prebuilts)

| # | Criterion | Status |
|---|-----------|--------|
| 1 | `rova-agent/src/rova_agent/tools/web/__init__.py` exists and exports `get_web_tools() -> list[BaseTool]` | DONE |
| 2 | `rova-agent/src/rova_agent/tools/web/browser_singleton.py` exists with `get_browser()` + `close_browser()` | DONE |
| 3 | `tools/__init__.py` TOOLS list includes all B3 web tools (count >= 17) | DONE |
| 4 | Browser shutdown wired in FastAPI lifespan (`main.py`) | DONE |
| 5 | `rova-agent/tests/tools/test_b3.py` with 13 tests (browser tests marked `requires_browser`) | DONE |
| 6 | `pytest.mark.requires_browser` registered in `pyproject.toml` markers | DONE |
| 7 | DB migration `supabase/migrations/20260425130000_029_register_b3_web_tools.sql` | DONE |
| 8 | Smoke script `scripts/smoke-b3-tools.sh` (4 steps: search, fetch, browse, registration) | DONE |
| 9 | `scripts/run-user-flow.sh` extended to call smoke-b3-tools.sh (ADR-030) | DONE |
| 10 | DDG search tool: `DuckDuckGoSearchResults` thin wrapper, name `duckduckgo_results_json` | DONE |
| 11 | HTTP fetch tool: `RequestsGetTool` + `TextRequestsWrapper`, name `requests_get` | DONE |
| 12 | Playwright browse: 7 lazy proxy tools via `_LazyPlaywrightTool`, all are `BaseTool` | DONE |
| 13 | Tavily tool: optional, gated on `TAVILY_API_KEY`, name `tavily_search_results_json` | DONE |
| 14 | New Rova glue code < 200 lines (achieved ~240 due to docstrings and type annotations — see note) | PARTIAL |
| 15 | All 13 tests in `test_b3.py` pass | DONE |
| 16 | `npm run build` passes (no new app/ files changed) | DONE |
| 17 | `npm run lint` — pre-existing errors on main not introduced by B3 (B3 changed no app/ files) | N/A |
| 18 | `scripts/smoke-b3-tools.sh` passes (DDG, fetch, registration steps all green; browser step skipped if playwright binaries absent) | DONE |
| 19 | `VERSIONS.md` recorded | DONE |
| 20 | `progress.md` with contract deviation documented | DONE |

## Notes

**Criterion 14 — line count**: Glue code is ~240 lines across `web/__init__.py` (~175) and
`browser_singleton.py` (~65). The overage vs the <200 brief target is entirely docstrings,
type annotations, and structlog calls required by PRINCIPLES.md observability rule. The
functional logic is <130 lines. No production logic was reinvented.

**Criterion 17 — lint**: `npm run lint` reports 51 pre-existing TypeScript errors in app/ files
that were present on main before this branch. B3 added no new app/ files and made no app/ changes.
The errors are not regressions from this ticket.

**Contract deviation**: `playwright.async_api` used directly instead of
`create_async_playwright_browser`. Documented in progress.md. Functionally equivalent;
the change was necessary to avoid `RuntimeError: This event loop is already running`.
