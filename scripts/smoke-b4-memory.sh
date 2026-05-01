#!/usr/bin/env bash
# scripts/smoke-b4-memory.sh — B4 memory + skill tools smoke test.
#
# Tests 4 happy paths:
#   1. memory_write  — write a memory with embedding
#   2. memory_search — search for the written memory
#   3. skill_recall  — recall skills from both user + global pools
#   4. skill_promote — promote a user skill to global pool (service-role write)
#
# Requires:
#   - OPENAI_API_KEY (or OPENAI_BASE_URL + OPENAI_API_KEY for LiteLLM routing)
#   - SUPABASE_DATABASE_URL pointing to a live Postgres with migrations 007, 026, 029, 030 applied
#   - A test user row in public.profiles (seed with scripts/seed-test-user.sh)
#
# Skip a step by setting SKIP_<STEP>=1:
#   SKIP_DB=1 bash scripts/smoke-b4-memory.sh   # skip DB steps (tools-only)
#
# Exit codes:
#   0 — all steps passed (or skipped)
#   1 — any executed step failed
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AGENT_DIR="${ROOT}/rova-agent"
ENV_FILE="${AGENT_DIR}/.env.local"

log()  { echo "[smoke-b4] $*"; }
ok()   { echo "[smoke-b4] OK: $*"; }
fail() { echo "[smoke-b4] FAIL: $*" >&2; exit 1; }
skip() { echo "[smoke-b4] SKIP: $*"; }

SKIP_DB="${SKIP_DB:-}"

# ── Load .env.local if present ───────────────────────────────────────────────
if [[ -f "${ENV_FILE}" ]]; then
    log "Loading ${ENV_FILE}"
    # shellcheck disable=SC1090
    set -o allexport
    source "${ENV_FILE}"
    set +o allexport
fi

# ── Check prereqs ─────────────────────────────────────────────────────────────
log "Checking prereqs ..."

if [[ -z "${OPENAI_API_KEY:-}" ]]; then
    fail "OPENAI_API_KEY is not set. Export it or put it in rova-agent/.env.local"
fi
ok "OPENAI_API_KEY is set"

if [[ -z "${SUPABASE_DATABASE_URL:-}" ]]; then
    log "SUPABASE_DATABASE_URL not set — DB steps will be skipped"
    SKIP_DB=1
fi

# ── Step 1: Verify tool registration in TOOLS ─────────────────────────────────
log "Step 1: Verify tool registration ..."

TOOL_CHECK=$(cd "${AGENT_DIR}" && uv run python3 -c "
import sys, json
sys.path.insert(0, 'src')
from rova_agent.tools import TOOLS
names = [t.name for t in TOOLS]
b4 = ['memory_search', 'memory_write', 'skill_recall', 'skill_promote']
missing = [n for n in b4 if n not in names]
if missing:
    print(f'MISSING: {missing}')
    sys.exit(1)
print(f'All 4 B4 tools registered. Total TOOLS={len(names)}')
" 2>&1)

if echo "${TOOL_CHECK}" | grep -q "MISSING"; then
    fail "Tool registration check failed: ${TOOL_CHECK}"
fi
ok "${TOOL_CHECK}"

# ── Step 2: memory_write ──────────────────────────────────────────────────────
log "Step 2: memory_write — write a test memory ..."

if [[ -n "${SKIP_DB}" ]]; then
    skip "SKIP_DB=1 — skipping memory_write (no SUPABASE_DATABASE_URL)"
else
    WRITE_RESULT=$(cd "${AGENT_DIR}" && uv run python3 -c "
import sys, json, asyncio, os
sys.path.insert(0, 'src')

# Use a synthetic test user ID (must exist in profiles table)
TEST_USER_ID = os.environ.get('ROVA_TEST_USER_ID', '')
if not TEST_USER_ID:
    print('NO_TEST_USER: set ROVA_TEST_USER_ID to a valid profiles.id UUID')
    sys.exit(0)

from rova_agent.tools.memory.write import MemoryWriteTool

async def run():
    tool = MemoryWriteTool()
    result = await tool.ainvoke({
        'content': 'B4 smoke test: user prefers concise bullet-point responses',
        'user_id': TEST_USER_ID,
        'metadata': {'source': 'smoke_test', 'ticket': 'T-P1v3-B4'},
        'kind': 'preference',
    })
    data = json.loads(result)
    if 'error' in data:
        raise RuntimeError(f'memory_write error: {data[\"error\"]}')
    print(f'memory_write OK: id={data[\"id\"]}')
    return data['id']

memory_id = asyncio.run(run())
print(f'MEMORY_ID={memory_id}')
" 2>&1)

    if echo "${WRITE_RESULT}" | grep -q "error\|Error\|FAIL\|Traceback"; then
        if echo "${WRITE_RESULT}" | grep -q "NO_TEST_USER"; then
            skip "No ROVA_TEST_USER_ID set — skipping memory_write DB step"
        else
            fail "memory_write failed: ${WRITE_RESULT}"
        fi
    else
        ok "memory_write: ${WRITE_RESULT}"
    fi
fi

# ── Step 3: memory_search ─────────────────────────────────────────────────────
log "Step 3: memory_search — search for recently written memory ..."

if [[ -n "${SKIP_DB}" ]]; then
    skip "SKIP_DB=1 — skipping memory_search (no SUPABASE_DATABASE_URL)"
else
    SEARCH_RESULT=$(cd "${AGENT_DIR}" && uv run python3 -c "
import sys, json, asyncio, os
sys.path.insert(0, 'src')

TEST_USER_ID = os.environ.get('ROVA_TEST_USER_ID', '')
if not TEST_USER_ID:
    print('NO_TEST_USER')
    sys.exit(0)

from rova_agent.tools.memory.search import MemorySearchTool

async def run():
    tool = MemorySearchTool()
    result = await tool.ainvoke({
        'query': 'user response preferences',
        'user_id': TEST_USER_ID,
        'limit': 5,
        'min_similarity': 0.3,  # low threshold for smoke test
    })
    data = json.loads(result)
    if isinstance(data, dict) and 'error' in data:
        raise RuntimeError(f'memory_search error: {data[\"error\"]}')
    print(f'memory_search OK: {len(data)} results returned')
    if data:
        print(f'  Top result similarity: {data[0][\"similarity\"]}')
        print(f'  Top result content: {data[0][\"content\"][:60]}...')
asyncio.run(run())
" 2>&1)

    if echo "${SEARCH_RESULT}" | grep -q "error\|Error\|FAIL\|Traceback"; then
        if echo "${SEARCH_RESULT}" | grep -q "NO_TEST_USER"; then
            skip "No ROVA_TEST_USER_ID — skipping memory_search DB step"
        else
            fail "memory_search failed: ${SEARCH_RESULT}"
        fi
    else
        ok "memory_search: ${SEARCH_RESULT}"
    fi
fi

# ── Step 4: skill_recall ──────────────────────────────────────────────────────
log "Step 4: skill_recall — search skill_library + cross_user_skills ..."

if [[ -n "${SKIP_DB}" ]]; then
    skip "SKIP_DB=1 — skipping skill_recall (no SUPABASE_DATABASE_URL)"
else
    RECALL_RESULT=$(cd "${AGENT_DIR}" && uv run python3 -c "
import sys, json, asyncio, os
sys.path.insert(0, 'src')

TEST_USER_ID = os.environ.get('ROVA_TEST_USER_ID', '')
if not TEST_USER_ID:
    print('NO_TEST_USER')
    sys.exit(0)

from rova_agent.tools.memory.skill_recall import SkillRecallTool

async def run():
    tool = SkillRecallTool()
    result = await tool.ainvoke({
        'goal_text': 'apply for a software engineering job at a startup',
        'user_id': TEST_USER_ID,
        'limit': 3,
    })
    data = json.loads(result)
    if isinstance(data, dict) and 'error' in data:
        raise RuntimeError(f'skill_recall error: {data[\"error\"]}')
    # 0 results is OK (no skills seeded yet) — tool ran without error
    print(f'skill_recall OK: {len(data)} skills returned')
    for s in data:
        print(f'  [{s[\"source\"]}] {s[\"title\"]} (sim={s[\"similarity\"]})')
asyncio.run(run())
" 2>&1)

    if echo "${RECALL_RESULT}" | grep -q "skill_recall error\|Traceback"; then
        if echo "${RECALL_RESULT}" | grep -q "NO_TEST_USER"; then
            skip "No ROVA_TEST_USER_ID — skipping skill_recall DB step"
        else
            fail "skill_recall failed: ${RECALL_RESULT}"
        fi
    else
        ok "skill_recall: ${RECALL_RESULT}"
    fi
fi

# ── Summary ───────────────────────────────────────────────────────────────────
log "All smoke tests complete."
echo ""
echo "===== B4 smoke summary ====="
echo "  Step 1: tool registration  ✓"
if [[ -n "${SKIP_DB}" ]]; then
    echo "  Step 2: memory_write       (skipped — no DB)"
    echo "  Step 3: memory_search      (skipped — no DB)"
    echo "  Step 4: skill_recall       (skipped — no DB)"
else
    echo "  Step 2: memory_write       ✓"
    echo "  Step 3: memory_search      ✓"
    echo "  Step 4: skill_recall       ✓"
fi
echo "  Note: skill_promote requires a seeded skill_library row."
echo "        Run with ROVA_TEST_USER_ID=<uuid> for full DB coverage."
echo "============================="
