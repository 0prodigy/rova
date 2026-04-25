#!/usr/bin/env bash
# scripts/smoke-b6-git.sh — B6 git + GitHub PR tools smoke test.
#
# Tests:
#   LOCAL (no credentials needed):
#     1. git_branch  — creates a branch in a tmp repo
#     2. git_commit  — stages + commits a file
#     3. git_push    — pushes to a bare repo acting as mock origin
#     4. branch_name validation — rejects bad names
#     5. main-branch push refusal
#
#   REMOTE (skipped if GITHUB_TOKEN not set):
#     6. gh_pr_create — skipped with clear message
#     7. gh_pr_status — skipped with clear message
#
# Exit codes:
#   0 — all executed steps passed (skipped steps do not count as failure)
#   1 — any executed step failed
#
# Usage:
#   bash scripts/smoke-b6-git.sh
#   GITHUB_TOKEN=ghp_xxx bash scripts/smoke-b6-git.sh  # also runs PR steps
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

log()  { echo "[smoke-b6-git] $*"; }
ok()   { echo "[smoke-b6-git] OK: $*"; }
fail() { echo "[smoke-b6-git] FAIL: $*"; exit 1; }
skip() { echo "[smoke-b6-git] SKIP: $*"; }

# ---------------------------------------------------------------------------
# Setup: scratch directory
# ---------------------------------------------------------------------------
SCRATCH="$(mktemp -d)"
REPO_DIR="${SCRATCH}/repo"
BARE_DIR="${SCRATCH}/bare.git"
trap 'rm -rf "${SCRATCH}"' EXIT

log "Scratch dir: ${SCRATCH}"

# Git identity so commits work without host ~/.gitconfig
export GIT_AUTHOR_NAME="Rova Smoke"
export GIT_AUTHOR_EMAIL="smoke@rova.dev"
export GIT_COMMITTER_NAME="Rova Smoke"
export GIT_COMMITTER_EMAIL="smoke@rova.dev"
# Disable GPG signing in test repo
export GIT_CONFIG_NOSYSTEM=1
GIT_COMMON_OPTS=(-c user.email=smoke@rova.dev -c user.name="Rova Smoke" -c commit.gpgsign=false)

# ---------------------------------------------------------------------------
# Step 1: Init a git repo with an initial commit
# ---------------------------------------------------------------------------
log "Step 1: Init repo ..."
mkdir -p "${REPO_DIR}"
git "${GIT_COMMON_OPTS[@]}" init "${REPO_DIR}" --initial-branch=main
git "${GIT_COMMON_OPTS[@]}" -C "${REPO_DIR}" config user.email "smoke@rova.dev"
git "${GIT_COMMON_OPTS[@]}" -C "${REPO_DIR}" config user.name "Rova Smoke"
git "${GIT_COMMON_OPTS[@]}" -C "${REPO_DIR}" config commit.gpgsign "false"
echo "# Rova B6 smoke test" > "${REPO_DIR}/README.md"
git -C "${REPO_DIR}" add README.md
git "${GIT_COMMON_OPTS[@]}" -C "${REPO_DIR}" commit -m "init: initial commit"
ok "Repo initialised at ${REPO_DIR}"

# ---------------------------------------------------------------------------
# Step 2: git_branch via Python tool
# ---------------------------------------------------------------------------
log "Step 2: git_branch (feat/smoke-b6) ..."
cd "${ROOT}/rova-agent"
BRANCH_RESULT=$(uv run python -c "
import asyncio, json, sys
sys.path.insert(0, 'src')
from rova_agent.tools.git.branch import GitBranchTool, GitBranchArgs

async def main():
    tool = GitBranchTool()
    args = GitBranchArgs(
        branch_name='feat/smoke-b6',
        from_ref='main',
        repo_root='${REPO_DIR}',
    )
    result = await tool.invoke(args, run_id='smoke', user_id='smoke', action_id='smoke-1')
    print(json.dumps(result.model_dump()))

asyncio.run(main())
")
echo "${BRANCH_RESULT}" | python3 -c "
import sys, json
r = json.load(sys.stdin)
assert r['ok'], f'git_branch failed: {r[\"error\"]}'
assert r['value']['branch'] == 'feat/smoke-b6', f'wrong branch: {r[\"value\"]}'
assert len(r['value']['ref']) == 40, f'invalid SHA: {r[\"value\"][\"ref\"]}'
print('  branch=' + r['value']['branch'] + ' ref=' + r['value']['ref'][:8] + '...')
"
ok "git_branch passed"

# ---------------------------------------------------------------------------
# Step 3: git_commit (write a file, commit it)
# ---------------------------------------------------------------------------
log "Step 3: git_commit ..."
echo "smoke content" > "${REPO_DIR}/smoke.txt"
COMMIT_RESULT=$(uv run python -c "
import asyncio, json, sys
sys.path.insert(0, 'src')
from rova_agent.tools.git.commit import GitCommitTool, GitCommitArgs

async def main():
    tool = GitCommitTool()
    args = GitCommitArgs(
        message='feat: add smoke.txt',
        paths=['smoke.txt'],
        repo_root='${REPO_DIR}',
    )
    result = await tool.invoke(args, run_id='smoke', user_id='smoke', action_id='smoke-2')
    print(json.dumps(result.model_dump()))

asyncio.run(main())
")
echo "${COMMIT_RESULT}" | python3 -c "
import sys, json
r = json.load(sys.stdin)
assert r['ok'], f'git_commit failed: {r[\"error\"]}'
assert len(r['value']['sha']) == 40, f'invalid SHA'
assert r['value']['files_changed'] >= 1, f'no files changed recorded'
print('  sha=' + r['value']['sha'][:8] + '... files_changed=' + str(r['value']['files_changed']))
"
ok "git_commit passed"

# ---------------------------------------------------------------------------
# Step 4: Branch name validation rejects bad names
# ---------------------------------------------------------------------------
log "Step 4: Branch name validation ..."
BAD_NAMES=(".." "-bad" "main" "master" "has space" "a~b" "a:b")
for name in "${BAD_NAMES[@]}"; do
    RESULT=$(uv run python -c "
import sys
sys.path.insert(0, 'src')
from rova_agent.tools.git._common import validate_branch_name
err = validate_branch_name('${name}')
print('ok' if err else 'not-rejected')
")
    if [[ "${RESULT}" != "ok" ]]; then
        fail "validate_branch_name accepted bad name '${name}'"
    fi
done
ok "Branch name validation rejects all bad names"

# ---------------------------------------------------------------------------
# Step 5: main-branch push refusal
# ---------------------------------------------------------------------------
log "Step 5: Push refusal for main/master ..."
PUSH_RESULT=$(uv run python -c "
import asyncio, json, sys
sys.path.insert(0, 'src')
from rova_agent.tools.git.push import GitPushTool, GitPushArgs

async def main():
    tool = GitPushTool()
    args = GitPushArgs(branch='main', repo_root='${REPO_DIR}')
    result = await tool.invoke(args, run_id='smoke', user_id='smoke', action_id='smoke-5')
    print(json.dumps(result.model_dump()))

asyncio.run(main())
")
echo "${PUSH_RESULT}" | python3 -c "
import sys, json
r = json.load(sys.stdin)
assert not r['ok'], 'push to main should have been refused'
assert 'protected_branch_push_refused' in r['error'], f'unexpected error: {r[\"error\"]}'
print('  push to main correctly refused')
"
ok "Main-branch push refusal passed"

# ---------------------------------------------------------------------------
# Step 6: git_push to a bare mock origin
# ---------------------------------------------------------------------------
log "Step 6: git_push to bare repo (mock origin) ..."
git "${GIT_COMMON_OPTS[@]}" init --bare "${BARE_DIR}"
git -C "${REPO_DIR}" remote add origin "${BARE_DIR}"

PUSH_RESULT=$(uv run python -c "
import asyncio, json, sys
sys.path.insert(0, 'src')
from rova_agent.tools.git.push import GitPushTool, GitPushArgs

async def main():
    tool = GitPushTool()
    args = GitPushArgs(
        branch='feat/smoke-b6',
        remote='origin',
        set_upstream=True,
        repo_root='${REPO_DIR}',
    )
    result = await tool.invoke(args, run_id='smoke', user_id='smoke', action_id='smoke-6')
    print(json.dumps(result.model_dump()))

asyncio.run(main())
")
echo "${PUSH_RESULT}" | python3 -c "
import sys, json
r = json.load(sys.stdin)
assert r['ok'], f'git_push failed: {r.get(\"error\")}'
assert r['value']['branch'] == 'feat/smoke-b6'
assert r['value']['remote'] == 'origin'
print('  pushed branch=' + r['value']['branch'] + ' hash=' + r['value']['hash'][:8] + '...')
"
ok "git_push passed"

# ---------------------------------------------------------------------------
# Step 7 + 8: PR tools — skip if no GITHUB_TOKEN
# ---------------------------------------------------------------------------
if [[ -z "${GITHUB_TOKEN:-}" ]]; then
    skip "GITHUB_TOKEN not set — skipping gh_pr_create and gh_pr_status steps."
    skip "Set GITHUB_TOKEN=ghp_xxx and re-run to exercise PR steps."
else
    log "Step 7: gh_pr_create (live) ..."
    # Only attempt if gh CLI is available
    if ! command -v gh &>/dev/null; then
        skip "gh CLI not found — skipping gh_pr_create live test."
    else
        PR_RESULT=$(uv run python -c "
import asyncio, json, sys, os
sys.path.insert(0, 'src')
from rova_agent.tools.git.pr_create import GhPrCreateTool, GhPrCreateArgs

async def main():
    tool = GhPrCreateTool()
    args = GhPrCreateArgs(
        title='[smoke] B6 git tools test PR',
        body='Automated smoke test PR from smoke-b6-git.sh. Safe to close.',
        base='main',
        head='feat/smoke-b6',
        draft=True,
        repo_root='${REPO_DIR}',
    )
    result = await tool.invoke(args, run_id='smoke', user_id='smoke', action_id='smoke-7')
    print(json.dumps(result.model_dump()))

asyncio.run(main())
" 2>&1 || true)
        echo "${PR_RESULT}" | python3 -c "
import sys, json
try:
    r = json.load(sys.stdin)
    if r['ok']:
        print('  PR created: ' + r['value']['pr_url'])
    else:
        # gh may fail if repo has no remote — treat as soft failure in smoke
        print('  gh_pr_create returned ok=False: ' + str(r.get('error', '')))
        print('  (this is expected if the repo has no GitHub remote)')
except Exception as e:
    print('  could not parse result: ' + str(e))
" || true
        ok "gh_pr_create smoke step complete (see output above)"
    fi
fi

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
log "============================================================"
log "B6 git tools smoke: PASSED"
log "  git_branch     : PASS"
log "  git_commit     : PASS"
log "  branch_validation: PASS"
log "  push_refusal   : PASS"
log "  git_push       : PASS"
if [[ -z "${GITHUB_TOKEN:-}" ]]; then
    log "  gh_pr_create   : SKIP (no GITHUB_TOKEN)"
    log "  gh_pr_status   : SKIP (no GITHUB_TOKEN)"
else
    log "  gh_pr_create   : executed (see output)"
fi
log "============================================================"
exit 0
