#!/usr/bin/env bash
# scripts/smoke-b2-tools.sh — B2 shell + file tools happy-path smoke test.
#
# Tests:
#   1. sandbox.assert_in_sandbox rejects /etc/passwd
#   2. bash_exec happy path (echo hello)
#   3. bash_exec cwd validation (inside sandbox)
#   4. file_edit happy path
#   5. read_file + write_file (FileManagementToolkit)
#   6. list_directory (FileManagementToolkit)
#   7. file_search (FileManagementToolkit)
#   8. TOOLS list contains 14+ tools including all B2 tools
#
# Exit codes:
#   0 — all steps passed
#   1 — any step failed
#
# Usage:
#   bash scripts/smoke-b2-tools.sh
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

log()  { echo "[smoke-b2-tools] $*"; }
ok()   { echo "[smoke-b2-tools] OK: $*"; }
fail() { echo "[smoke-b2-tools] FAIL: $*"; exit 1; }

# Use a temp dir as sandbox for smoke test
SMOKE_SANDBOX="$(mktemp -d)"
trap 'rm -rf "${SMOKE_SANDBOX}"' EXIT
export ROVA_SANDBOX_ROOT="${SMOKE_SANDBOX}"

log "Sandbox root: ${SMOKE_SANDBOX}"

# Preamble added to all inline Python: redirects structlog to stderr so
# stdout is pure data (JSON / status strings) for shell capture.
PYSETUP='
import sys
import structlog
structlog.configure(logger_factory=structlog.PrintLoggerFactory(file=sys.stderr))
sys.path.insert(0, "src")
'

# ---------------------------------------------------------------------------
# Step 1: sandbox.assert_in_sandbox rejects /etc/passwd
# ---------------------------------------------------------------------------
log "Step 1: assert_in_sandbox rejects /etc/passwd ..."
cd "${ROOT}/rova-agent"
RESULT=$(uv run python -c "
${PYSETUP}
from rova_agent.tools.sandbox import assert_in_sandbox
try:
    assert_in_sandbox('/etc/passwd')
    print('NOT_REJECTED')
except ValueError:
    print('REJECTED')
" 2>/dev/null)
[[ "${RESULT}" == "REJECTED" ]] || fail "assert_in_sandbox did not reject /etc/passwd"
ok "assert_in_sandbox correctly rejected /etc/passwd"

# ---------------------------------------------------------------------------
# Step 2: bash_exec happy path (echo hello)
# ---------------------------------------------------------------------------
log "Step 2: bash_exec echo hello ..."
RESULT=$(uv run python -c "
${PYSETUP}
import asyncio, json
from rova_agent.tools.shell.bash import BashExecTool

async def main():
    tool = BashExecTool()
    raw = await tool.ainvoke({'command': 'echo hello'})
    return json.loads(raw)

r = asyncio.run(main())
print(json.dumps(r))
" 2>/dev/null)
echo "${RESULT}" | python3 -c "
import sys, json
r = json.load(sys.stdin)
assert r['returncode'] == 0, f'bad returncode: {r}'
assert 'hello' in r['stdout'], f'missing hello in stdout: {r}'
print('  returncode=0 stdout contains hello')
"
ok "bash_exec happy path passed"

# ---------------------------------------------------------------------------
# Step 3: bash_exec with explicit cwd inside sandbox
# ---------------------------------------------------------------------------
log "Step 3: bash_exec with explicit cwd inside sandbox ..."
mkdir -p "${SMOKE_SANDBOX}/work"
RESULT=$(uv run python -c "
${PYSETUP}
import asyncio, json, os
from rova_agent.tools.shell.bash import BashExecTool

async def main():
    tool = BashExecTool()
    raw = await tool.ainvoke({'command': 'pwd', 'cwd': os.environ['ROVA_SANDBOX_ROOT'] + '/work'})
    return json.loads(raw)

r = asyncio.run(main())
print(json.dumps(r))
" 2>/dev/null)
echo "${RESULT}" | python3 -c "
import sys, json
r = json.load(sys.stdin)
assert r['returncode'] == 0, f'bad returncode: {r}'
print('  returncode=0')
"
ok "bash_exec with sandbox cwd passed"

# ---------------------------------------------------------------------------
# Step 4: file_edit happy path
# ---------------------------------------------------------------------------
log "Step 4: file_edit happy path ..."
TARGET="${SMOKE_SANDBOX}/test-edit.txt"
echo "hello world" > "${TARGET}"
RESULT=$(uv run python -c "
${PYSETUP}
import asyncio, os
from rova_agent.tools.files.edit import FileEditTool

async def main():
    tool = FileEditTool()
    return await tool.ainvoke({
        'path': os.environ['ROVA_SANDBOX_ROOT'] + '/test-edit.txt',
        'old_string': 'world',
        'new_string': 'rova',
    })

print(asyncio.run(main()))
" 2>/dev/null)
[[ "${RESULT}" == ok* ]] || fail "file_edit failed: ${RESULT}"
CONTENT=$(cat "${TARGET}")
[[ "${CONTENT}" == "hello rova" ]] || fail "file_edit wrote wrong content: ${CONTENT}"
ok "file_edit happy path passed"

# ---------------------------------------------------------------------------
# Step 5: write_file + read_file (FileManagementToolkit)
# ---------------------------------------------------------------------------
log "Step 5: write_file + read_file ..."
RESULT=$(uv run python -c "
${PYSETUP}
import asyncio
from rova_agent.tools.files.toolkit import get_file_tools

async def main():
    tools = {t.name: t for t in get_file_tools()}
    write_result = await tools['write_file'].arun({'file_path': 'smoke.txt', 'text': 'rova smoke'})
    read_result = await tools['read_file'].arun({'file_path': 'smoke.txt'})
    assert 'rova smoke' in read_result, f'unexpected read: {read_result!r}'
    print('OK')

asyncio.run(main())
" 2>/dev/null)
[[ "${RESULT}" == "OK" ]] || fail "write_file/read_file failed: ${RESULT}"
ok "write_file + read_file passed"

# ---------------------------------------------------------------------------
# Step 6: list_directory (FileManagementToolkit)
# ---------------------------------------------------------------------------
log "Step 6: list_directory ..."
RESULT=$(uv run python -c "
${PYSETUP}
import asyncio
from rova_agent.tools.files.toolkit import get_file_tools

async def main():
    tools = {t.name: t for t in get_file_tools()}
    result = await tools['list_directory'].arun({})
    assert result and len(result.strip()) > 0, f'empty listing: {result!r}'
    print('OK')

asyncio.run(main())
" 2>/dev/null)
[[ "${RESULT}" == "OK" ]] || fail "list_directory failed: ${RESULT}"
ok "list_directory passed"

# ---------------------------------------------------------------------------
# Step 7: file_search (FileManagementToolkit)
# ---------------------------------------------------------------------------
log "Step 7: file_search ..."
RESULT=$(uv run python -c "
${PYSETUP}
import asyncio
from rova_agent.tools.files.toolkit import get_file_tools

async def main():
    tools = {t.name: t for t in get_file_tools()}
    result = await tools['file_search'].arun({'pattern': '*.txt'})
    assert len(result.strip()) > 0, f'no .txt found: {result!r}'
    print('OK')

asyncio.run(main())
" 2>/dev/null)
[[ "${RESULT}" == "OK" ]] || fail "file_search failed: ${RESULT}"
ok "file_search passed"

# ---------------------------------------------------------------------------
# Step 8: TOOLS list count + B2 tools present
# ---------------------------------------------------------------------------
log "Step 8: TOOLS count + B2 tool presence ..."
RESULT=$(uv run python -c "
${PYSETUP}
from rova_agent.tools import TOOLS
names = {t.name for t in TOOLS}
required = {'bash_exec', 'file_edit', 'read_file', 'write_file', 'list_directory', 'file_search'}
missing = required - names
assert not missing, f'Missing tools: {missing}'
assert len(TOOLS) >= 14, f'Too few tools: {len(TOOLS)}'
print(f'count={len(TOOLS)} OK')
" 2>/dev/null)
[[ "${RESULT}" == *"OK"* ]] || fail "TOOLS check failed: ${RESULT}"
log "  ${RESULT}"
ok "TOOLS list check passed"

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
log "============================================================"
log "B2 shell + file tools smoke: PASSED"
log "  sandbox_enforcement  : PASS"
log "  bash_exec            : PASS"
log "  bash_exec_cwd        : PASS"
log "  file_edit            : PASS"
log "  write_file+read_file : PASS"
log "  list_directory       : PASS"
log "  file_search          : PASS"
log "  TOOLS list           : PASS"
log "============================================================"
exit 0
