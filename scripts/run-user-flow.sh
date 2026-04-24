#!/usr/bin/env bash
# scripts/run-user-flow.sh — Full E2E smoke-goal user flow.
#
# On a clean clone with .env.local containing at least ANTHROPIC_API_KEY,
# this script:
#   1. Builds all images.
#   2. Brings up the core docker-compose stack.
#   3. Polls each service health endpoint until ready (timeout=120s each).
#   4. Seeds the smoke-goal test user.
#   5. Drives one POST /goal → waits for agent_runs.status='complete'.
#   6. Verifies one agent_observations row was written.
#   7. Tears down.
#   8. Exits 0 on success, 1 on any failure.
#
# No hidden sleeps — all waits are poll loops with explicit timeouts.
# CI-safe: honours ROVA_SKIP_BUILD=1 to skip the docker build step.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# ── Configuration ─────────────────────────────────────────────────────────────
AGENT_URL="${AGENT_URL:-http://localhost:8000}"
WEB_URL="${WEB_URL:-http://localhost:3000}"
LITELLM_URL="${LITELLM_URL:-http://localhost:4000}"
LANGFUSE_URL="${LANGFUSE_URL:-http://localhost:4200}"
POLL_INTERVAL=3        # seconds between health polls
MAX_WAIT=180           # seconds before giving up on a service
GOAL_TIMEOUT=120       # seconds to wait for run completion

TEST_USER_ID="00000000-0000-0000-0000-000000000001"
TEST_PROMPT="Rova smoke goal — please greet me in one sentence."

# Postgres connection for verification
PGHOST="${PGHOST:-localhost}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-postgres}"
PGPASSWORD="${PGPASSWORD:-postgres}"
PGDATABASE="${PGDATABASE:-postgres}"

log()   { echo "[run-user-flow.sh] $*"; }
fail()  { log "FAIL: $*"; exit 1; }
ok()    { log "OK: $*"; }

# ── 1. Build images ───────────────────────────────────────────────────────────
if [[ "${ROVA_SKIP_BUILD:-0}" != "1" ]]; then
  log "Step 1: Building images ..."
  "${REPO_ROOT}/scripts/build.sh"
fi

# ── 2. Bring up stack ─────────────────────────────────────────────────────────
log "Step 2: Starting docker-compose stack ..."
ENV_FILE="${REPO_ROOT}/.env.local"
if [[ ! -f "${ENV_FILE}" ]]; then
  ENV_FILE="${REPO_ROOT}/.env.example"
  log "No .env.local found — using .env.example (set ANTHROPIC_API_KEY for real LLM calls)"
fi

docker compose \
  --project-directory "${REPO_ROOT}" \
  --env-file "${ENV_FILE}" \
  up --build --remove-orphans -d

# ── Helper: poll a URL until HTTP 200 ─────────────────────────────────────────
wait_for_url() {
  local label="$1"
  local url="$2"
  local deadline=$(( $(date +%s) + MAX_WAIT ))
  log "Waiting for ${label} at ${url} ..."
  while true; do
    if curl -sf --max-time 5 "${url}" > /dev/null 2>&1; then
      ok "${label} is healthy"
      return 0
    fi
    if (( $(date +%s) >= deadline )); then
      fail "${label} did not become healthy within ${MAX_WAIT}s (${url})"
    fi
    sleep "${POLL_INTERVAL}"
  done
}

# ── 3. Poll health endpoints ───────────────────────────────────────────────────
log "Step 3: Polling service health endpoints ..."
wait_for_url "rova-agent"   "${AGENT_URL}/health"
wait_for_url "rova-web"     "${WEB_URL}/api/health"
wait_for_url "litellm"      "${LITELLM_URL}/health"
wait_for_url "langfuse-web" "${LANGFUSE_URL}/api/public/health"

# ── 4. Apply migrations ───────────────────────────────────────────────────────
log "Step 4: Applying migrations ..."
# Run migrations against the local Postgres (same container-exposed port)
MIGRATION_DIR="${REPO_ROOT}/infra/supabase/migrations"
for f in $(ls "${MIGRATION_DIR}"/*.sql | sort); do
  log "  Applying $(basename "${f}") ..."
  PGPASSWORD="${PGPASSWORD}" psql \
    -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d "${PGDATABASE}" \
    -f "${f}" \
    --on-error-stop \
    -q 2>&1 | grep -v "^$" || true
done
ok "Migrations applied"

# ── 5. Seed test user ─────────────────────────────────────────────────────────
log "Step 5: Seeding test user ..."
PGHOST="${PGHOST}" PGPORT="${PGPORT}" PGUSER="${PGUSER}" \
PGPASSWORD="${PGPASSWORD}" PGDATABASE="${PGDATABASE}" \
"${REPO_ROOT}/scripts/seed-test-user.sh"

# ── 6. POST /goal — trigger smoke run ─────────────────────────────────────────
log "Step 6: Submitting smoke goal ..."
RESPONSE=$(curl -sf --max-time 10 \
  -X POST "${AGENT_URL}/goal" \
  -H "Content-Type: application/json" \
  -d "{\"user_id\": \"${TEST_USER_ID}\", \"prompt\": \"${TEST_PROMPT}\"}")

RUN_ID=$(echo "${RESPONSE}" | python3 -c "import sys,json; print(json.load(sys.stdin)['run_id'])" 2>/dev/null || true)
if [[ -z "${RUN_ID}" ]]; then
  fail "POST /goal did not return a run_id. Response: ${RESPONSE}"
fi
ok "Run submitted: run_id=${RUN_ID}"

# ── 7. Poll agent_runs until status='complete' ────────────────────────────────
log "Step 7: Waiting for run to complete (run_id=${RUN_ID}) ..."
DEADLINE=$(( $(date +%s) + GOAL_TIMEOUT ))
while true; do
  STATUS=$(PGPASSWORD="${PGPASSWORD}" psql \
    -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d "${PGDATABASE}" \
    -t -c "SELECT status FROM agent_runs WHERE id='${RUN_ID}'::uuid" 2>/dev/null | tr -d ' \n')
  if [[ "${STATUS}" == "complete" ]]; then
    ok "Run completed (status=complete)"
    break
  fi
  if [[ "${STATUS}" == "failed" ]]; then
    fail "Run status is 'failed' for run_id=${RUN_ID}"
  fi
  if (( $(date +%s) >= DEADLINE )); then
    fail "Run did not complete within ${GOAL_TIMEOUT}s (last status=${STATUS})"
  fi
  sleep "${POLL_INTERVAL}"
done

# ── 8. Verify agent_observations row exists ───────────────────────────────────
log "Step 8: Verifying agent_observations row ..."
OBS_COUNT=$(PGPASSWORD="${PGPASSWORD}" psql \
  -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d "${PGDATABASE}" \
  -t -c "SELECT COUNT(*) FROM agent_observations WHERE run_id='${RUN_ID}'::uuid" 2>/dev/null | tr -d ' \n')
if [[ "${OBS_COUNT}" -lt "1" ]]; then
  fail "Expected at least 1 agent_observations row for run_id=${RUN_ID}, got ${OBS_COUNT}"
fi
ok "agent_observations row present (count=${OBS_COUNT})"

# ── 9. Run pytest (unit + graph wiring tests) ─────────────────────────────────
log "Step 9: Running pytest in rova-agent/ ..."
(
  cd "${REPO_ROOT}/rova-agent"
  python -m pytest -q --tb=short tests/ 2>&1
)
ok "pytest passed"

# ── 10. Run npm build + lint in app/ ─────────────────────────────────────────
log "Step 10: Running npm run build in app/ ..."
(
  cd "${REPO_ROOT}/app"
  npm run build 2>&1 | tail -20
)
ok "npm run build passed"

# ── 11. Tear down ─────────────────────────────────────────────────────────────
log "Step 11: Tearing down stack ..."
docker compose \
  --project-directory "${REPO_ROOT}" \
  down --remove-orphans

ok "Stack torn down cleanly."
log "============================================================"
log "E2E smoke-goal flow: PASSED"
log "run_id=${RUN_ID}"
log "============================================================"
exit 0
