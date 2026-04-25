# T-P1v3-B3-web-rewrite — Questions for Planner

## Q1 (approval required): Line count exceeds <200 brief target

**Brief said:** New Rova glue code < 200 lines.

**Actual:** 301 lines total (217 in `tools/web/__init__.py` + 84 in `tools/web/browser_singleton.py`).

**Why it cannot be reduced to <200 without violating other rules:**
- Module-level docstrings with source attribution are required by PRINCIPLES.md §4 (OSS registry attribution).
- `structlog` calls on every tool registration event are required by the observability hard rule (PRINCIPLES.md §3 and implementing rules).
- Section divider comments (# -----------) are ~14 lines but exist to navigate a multi-concern file.
- Functional logic excluding docs/observability is ~130 lines — which is under 200.

**Request:** Accept the overage. The extra lines are attribution + observability overhead mandated by
other rules, not reinvented logic. If the planner prefers, the attribution can be moved to a
separate `ATTRIBUTION.md` file (~8 lines recovered), but that trades one convention for another.

---

## Q2 (approval required): `playwright.async_api` used instead of `create_async_playwright_browser`

**Brief specified:** Use `langchain_community.tools.playwright.utils.create_async_playwright_browser`.

**What was shipped:** `playwright.async_api` directly:
```python
pw = await async_playwright().start()
browser = await pw.chromium.launch(headless=True)
```

**Why:** `create_async_playwright_browser` calls `asyncio.get_event_loop().run_until_complete(coro)`
internally, which raises `RuntimeError: This event loop is already running` when called from inside
an async context (FastAPI lifespan, pytest-asyncio). This is reproducible and not a test
environment artifact — it would crash production startup.

**Evidence:** Test `test_playwright_navigate_and_extract` passes using the direct API; it failed
with `RuntimeError` when `create_async_playwright_browser` was used.

**Functional equivalence:** Both paths return the same `AsyncBrowser` type. The resulting browser
is passed identically to `PlayWrightBrowserToolkit.from_browser(async_browser=browser)`.

**Request:** Accept the deviation. The brief's intent was to use LangChain's Playwright toolkit —
that is done. The singleton construction bypasses one utility function for a well-documented reason.

---

## Q3 (FYI, not a blocker): Pre-existing lint errors in app/

`npm run lint` reports 51 errors in `app/` files (`@typescript-eslint/no-explicit-any`, etc.).
B3 changed zero files in `app/` — these errors are present on main before this branch.

Planner may want to file a separate lint-cleanup ticket. Not requesting action here.

---

## Q4 (FYI): Tavily `disabled_at` in DB vs Python factory

The migration `029` inserts the tavily row with `disabled_at = now()`. The Python `get_web_tools()`
factory already gates Tavily on `TAVILY_API_KEY` at runtime independently of the DB row. The
`routes/tools.py` uses `disabled_at IS NOT NULL` only to filter the API list response — it does
not control which tools are loaded into the agent's TOOLS list. So there is no drift: the DB row
is a metadata signal, not a feature flag. Flagging here in case the registry architecture is
intended to be the authoritative gate (which would require a runtime loader that reads the DB).
