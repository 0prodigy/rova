#!/usr/bin/env bash
# scripts/smoke-b3-tools.sh — B3 web tools smoke test (search, fetch, browse).
#
# Tests:
#   LIVE (network required):
#     1. Web search — DDG search for "Anthropic Claude"
#     2. Web fetch  — HTTP GET on https://example.com
#   BROWSER (skipped if Playwright not installed):
#     3. Navigate to https://example.com and extract page title via Playwright
#   ALWAYS:
#     4. Verify tool registration in TOOLS
#
# Exit codes:
#   0 — all executed steps passed (skipped steps are not failures)
#   1 — any executed step failed
#
# Usage:
#   bash scripts/smoke-b3-tools.sh
#   OFFLINE=1 bash scripts/smoke-b3-tools.sh     # skip live network steps
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AGENT_DIR="${ROOT}/rova-agent"

log()  { echo "[smoke-b3-tools] $*"; }
ok()   { echo "[smoke-b3-tools] OK: $*"; }
fail() { echo "[smoke-b3-tools] FAIL: $*"; exit 1; }
skip() { echo "[smoke-b3-tools] SKIP: $*"; }

OFFLINE="${OFFLINE:-}"

# ---------------------------------------------------------------------------
# Step 1: Web search — DuckDuckGo "Anthropic Claude"
# ---------------------------------------------------------------------------
log "Step 1: Web search (DuckDuckGo) ..."
if [[ -n "${OFFLINE}" ]]; then
    skip "OFFLINE=1 — skipping live DDG search"
else
    SEARCH_RESULT=$(cd "${AGENT_DIR}" && uv run python3 -c "
import sys
sys.path.insert(0, 'src')
from langchain_community.tools import DuckDuckGoSearchResults

tool = DuckDuckGoSearchResults(num_results=3)
result = tool.invoke('Anthropic Claude')
print(result[:200] if len(result) > 200 else result)
print('---SEARCH_OK---')
" 2>&1 || echo "SEARCH_FAILED")

    if echo "${SEARCH_RESULT}" | grep -q "SEARCH_OK"; then
        ok "DDG search returned results"
        echo "  Preview: $(echo "${SEARCH_RESULT}" | head -1)"
    elif echo "${SEARCH_RESULT}" | grep -qiE "rate.?limit|429|RatelimitException|DuckDuckGoSearchException"; then
        skip "DDG rate-limited (common in CI/test environments) — treating as soft skip"
    else
        fail "DDG search failed: ${SEARCH_RESULT}"
    fi
fi

# ---------------------------------------------------------------------------
# Step 2: Web fetch — https://example.com
# ---------------------------------------------------------------------------
log "Step 2: Web fetch (https://example.com) ..."
if [[ -n "${OFFLINE}" ]]; then
    skip "OFFLINE=1 — skipping live fetch"
else
    FETCH_RESULT=$(cd "${AGENT_DIR}" && uv run python3 -c "
import sys
sys.path.insert(0, 'src')
from langchain_community.tools.requests.tool import RequestsGetTool
from langchain_community.utilities.requests import TextRequestsWrapper

tool = RequestsGetTool(
    requests_wrapper=TextRequestsWrapper(
        headers={'User-Agent': 'Mozilla/5.0 (compatible; RovaAgent/1.0)'}
    ),
    allow_dangerous_requests=True,
)
result = tool.invoke('https://example.com')
if 'Example Domain' in result:
    print('FETCH_OK: Example Domain found in response')
else:
    print('FETCH_FAIL: Example Domain not found')
    print(result[:300])
" 2>&1)

    if echo "${FETCH_RESULT}" | grep -q "FETCH_OK"; then
        ok "Web fetch succeeded: example.com returned 'Example Domain'"
    else
        fail "Web fetch failed: ${FETCH_RESULT}"
    fi
fi

# ---------------------------------------------------------------------------
# Step 3: Browser via Playwright (skip if not installed)
# ---------------------------------------------------------------------------
log "Step 3: Playwright browse (https://example.com) ..."

PLAYWRIGHT_CHECK=$(cd "${AGENT_DIR}" && uv run python3 -c "
import importlib.util
spec = importlib.util.find_spec('playwright')
print('available' if spec is not None else 'missing')
" 2>&1)

if [[ "${PLAYWRIGHT_CHECK}" != "available" ]]; then
    skip "playwright not installed — skipping browser test"
else
    if [[ -n "${OFFLINE}" ]]; then
        skip "OFFLINE=1 — skipping live browser test"
    else
        BROWSE_RESULT=$(cd "${AGENT_DIR}" && uv run python3 -c "
import asyncio, sys
sys.path.insert(0, 'src')

async def main():
    from rova_agent.tools.web.browser_singleton import get_browser, close_browser
    from langchain_community.agent_toolkits import PlayWrightBrowserToolkit

    browser = await get_browser()
    try:
        toolkit = PlayWrightBrowserToolkit.from_browser(async_browser=browser)
        tool_map = {t.name: t for t in toolkit.get_tools()}
        navigate = tool_map['navigate_browser']
        extract = tool_map['extract_text']
        current = tool_map['current_webpage']

        await navigate._arun(url='https://example.com')
        url = await current._arun()
        text = await extract._arun()

        if 'Example Domain' in text:
            print('BROWSE_OK: url=' + str(url))
            print('BROWSE_OK: text_preview=' + text[:80].replace(chr(10), ' '))
        else:
            print('BROWSE_FAIL: Example Domain not in text')
            print(text[:300])
    finally:
        await close_browser()

asyncio.run(main())
" 2>&1)

        if echo "${BROWSE_RESULT}" | grep -q "BROWSE_OK"; then
            ok "Playwright browse succeeded"
            echo "${BROWSE_RESULT}" | grep "BROWSE_OK" | while IFS= read -r line; do
                echo "  ${line}"
            done
        else
            fail "Playwright browse failed: ${BROWSE_RESULT}"
        fi
    fi
fi

# ---------------------------------------------------------------------------
# Step 4: Verify tool registration in TOOLS
# ---------------------------------------------------------------------------
log "Step 4: Verify B3 tools registered in TOOLS ..."
TOOLS_CHECK=$(cd "${AGENT_DIR}" && uv run python3 -c "
import sys
sys.path.insert(0, 'src')
from rova_agent.tools import TOOLS

expected = {
    'duckduckgo_results_json',
    'requests_get',
    'click_element',
    'navigate_browser',
    'previous_webpage',
    'extract_text',
    'extract_hyperlinks',
    'get_elements',
    'current_webpage',
}
names = {t.name for t in TOOLS}
missing = expected - names
if missing:
    print('TOOLS_FAIL: missing=' + str(missing))
else:
    print('TOOLS_OK: count=' + str(len(TOOLS)) + ' web_tools_present=True')
" 2>&1 | grep -E "TOOLS_OK|TOOLS_FAIL" | head -1)

if echo "${TOOLS_CHECK}" | grep -q "TOOLS_OK"; then
    ok "All B3 tools registered: ${TOOLS_CHECK}"
else
    fail "Tool registration check failed: ${TOOLS_CHECK}"
fi

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
log "============================================================"
log "B3 web tools smoke: PASSED"
if [[ -n "${OFFLINE}" ]]; then
    log "  web_search (DDG)  : SKIP (OFFLINE)"
    log "  web_fetch         : SKIP (OFFLINE)"
    log "  playwright browse  : SKIP (OFFLINE)"
else
    log "  web_search (DDG)  : executed (see output)"
    log "  web_fetch         : PASS"
    log "  playwright browse  : executed (see output)"
fi
log "  tools_registration : PASS"
log "============================================================"
exit 0
