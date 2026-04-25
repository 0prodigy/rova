-- =============================================================================
-- Migration 029 — tool_registry: register B3 web tools (search, fetch, browse)
-- Depends on: tool_registry table (migration 026), B6 migration 028.
-- Owner: B3 (T-P1v3-B3-web-rewrite)
--
-- Context:
--   B3 ships three categories of web tools backed by LangChain community prebuilts:
--     1. duckduckgo_results_json — DuckDuckGoSearchResults (OSS, no API key)
--     2. requests_get            — RequestsGetTool (HTTP fetch, no API key)
--     3. 7 Playwright tools      — lazy browser proxy (headless Chromium)
--
--   Optional: tavily_search_results_json — TavilySearchResults (TAVILY_API_KEY required)
--
--   sandbox_required = FALSE for search/fetch (no shell execution).
--   sandbox_required = TRUE  for Playwright tools (browser = external process).
--   auth_required    = FALSE for all B3 core-path tools.
--   auth_required    = TRUE  for tavily (requires TAVILY_API_KEY).
--
-- RLS: service-role only (tool_registry is internal infra, not user-facing data).
-- =============================================================================

INSERT INTO public.tool_registry
    (name, version, category, description, implementation_path,
     sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
    -- ── Search tools ──────────────────────────────────────────────────────────
    (
        'duckduckgo_results_json',
        '1.0.0',
        'web',
        'Search the web with DuckDuckGo. Returns JSON results with URLs and snippets. No API key required.',
        'langchain_community.tools:DuckDuckGoSearchResults',
        false,
        false,
        ARRAY[]::text[],
        NULL   -- enabled
    ),
    (
        'tavily_search_results_json',
        '1.0.0',
        'web',
        'Search the web via Tavily (higher quality, includes structured results). Requires TAVILY_API_KEY.',
        'langchain_community.tools.tavily_search:TavilySearchResults',
        false,
        true,
        ARRAY['TAVILY_API_KEY']::text[],
        now()  -- disabled until API key configured; runtime enables when env var set
    ),
    -- ── Fetch tool ────────────────────────────────────────────────────────────
    (
        'requests_get',
        '1.0.0',
        'web',
        'Fetch the text content of a URL via HTTP GET. SSRF-safe behind Envoy egress allow-list (ADR-022).',
        'langchain_community.tools.requests.tool:RequestsGetTool',
        false,
        false,
        ARRAY[]::text[],
        NULL   -- enabled
    ),
    -- ── Playwright browse tools ───────────────────────────────────────────────
    (
        'click_element',
        '1.0.0',
        'web-browse',
        'Click on an element in the browser using a CSS selector.',
        'rova_agent.tools.web:_LazyPlaywrightTool',
        true,
        false,
        ARRAY[]::text[],
        NULL
    ),
    (
        'navigate_browser',
        '1.0.0',
        'web-browse',
        'Navigate the browser to a URL.',
        'rova_agent.tools.web:_LazyPlaywrightTool',
        true,
        false,
        ARRAY[]::text[],
        NULL
    ),
    (
        'previous_webpage',
        '1.0.0',
        'web-browse',
        'Navigate back to the previous webpage in browser history.',
        'rova_agent.tools.web:_LazyPlaywrightTool',
        true,
        false,
        ARRAY[]::text[],
        NULL
    ),
    (
        'extract_text',
        '1.0.0',
        'web-browse',
        'Extract all text content from the current webpage.',
        'rova_agent.tools.web:_LazyPlaywrightTool',
        true,
        false,
        ARRAY[]::text[],
        NULL
    ),
    (
        'extract_hyperlinks',
        '1.0.0',
        'web-browse',
        'Extract all hyperlinks (href + text) from the current webpage.',
        'rova_agent.tools.web:_LazyPlaywrightTool',
        true,
        false,
        ARRAY[]::text[],
        NULL
    ),
    (
        'get_elements',
        '1.0.0',
        'web-browse',
        'Get elements from the current webpage matching a CSS selector.',
        'rova_agent.tools.web:_LazyPlaywrightTool',
        true,
        false,
        ARRAY[]::text[],
        NULL
    ),
    (
        'current_webpage',
        '1.0.0',
        'web-browse',
        'Return the URL of the current webpage in the browser.',
        'rova_agent.tools.web:_LazyPlaywrightTool',
        true,
        false,
        ARRAY[]::text[],
        NULL
    )
ON CONFLICT (name) DO UPDATE SET
    implementation_path = EXCLUDED.implementation_path,
    version             = EXCLUDED.version,
    category            = EXCLUDED.category,
    description         = EXCLUDED.description,
    sandbox_required    = EXCLUDED.sandbox_required,
    auth_required       = EXCLUDED.auth_required,
    auth_keys           = EXCLUDED.auth_keys,
    disabled_at         = EXCLUDED.disabled_at,
    updated_at          = now();

-- Hot-reload notify
SELECT pg_notify('tool_registry_update', 'b3_web_tools_registered');
