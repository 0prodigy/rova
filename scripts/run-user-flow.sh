#!/usr/bin/env bash
# scripts/run-user-flow.sh — Full E2E smoke-goal user flow.
#
# Requires:
#   - supabase CLI >= 2.0 (brew install supabase/tap/supabase)
#   - Docker daemon running
#   - .env.local containing at least ANTHROPIC_API_KEY
#
# What this script does:
#   1. Starts Supabase-local stack (ports 54321–54324).
#   2. Applies all migrations via `supabase db reset --no-seed`.
#   3. Seeds the smoke-goal test user against Supabase-local (port 54322).
#   4. Exports SUPABASE_DATABASE_URL / SUPABASE_URL / keys from `supabase status`.
#   5. Brings up the core docker-compose stack (Langfuse, LiteLLM, rova-agent, etc.).
#   6. Polls each service health endpoint until ready (timeout per service).
#   7. Submits a smoke goal (POST /goal) and waits for run completion.
#   8. Verifies one agent_observations row was written.
#   9. Runs pytest (rova-agent unit tests).
#  10. Runs npm run build in app/.
#  11. Tears down: docker compose down -v && supabase stop.
#  12. Exits 0 on success, 1 on any failure.
#
# No hidden sleeps — all waits are poll loops with explicit timeouts.
# CI-safe: honours ROVA_SKIP_BUILD=1 to skip the docker build step.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT}"

# ── Configuration ─────────────────────────────────────────────────────────────
AGENT_URL="${AGENT_URL:-http://localhost:8000}"
WEB_URL="${WEB_URL:-http://localhost:3000}"
LITELLM_URL="${LITELLM_URL:-http://localhost:4000}"
LANGFUSE_URL="${LANGFUSE_URL:-http://localhost:3002}"
POLL_INTERVAL=3        # seconds between health polls
MAX_WAIT=180           # seconds before giving up on a service
GOAL_TIMEOUT=120       # seconds to wait for run completion

# Phase 2 Slice 2b — multi-tenant. Test user UUID is no longer hard-coded;
# step 4 below seeds a fresh user and captures its id. ROVA_TEST_USER_ID
# may be exported externally to pin the id (e.g. CI matrix).
TEST_USER_ID=""
TEST_PROMPT="Rova smoke goal — please greet me in one sentence."

# Supabase-local Postgres connection for verification queries
SUPABASE_PGHOST="127.0.0.1"
SUPABASE_PGPORT="54322"
SUPABASE_PGUSER="postgres"
SUPABASE_PGPASSWORD="postgres"
SUPABASE_PGDATABASE="postgres"

log()   { echo "[run-user-flow.sh] $*"; }
fail()  { log "FAIL: $*"; exit 1; }
ok()    { log "OK: $*"; }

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

# ── 1. Build images ───────────────────────────────────────────────────────────
if [[ "${ROVA_SKIP_BUILD:-0}" != "1" ]]; then
  log "Step 1: Building images ..."
  "${ROOT}/scripts/build.sh"
fi

# ── 2. Supabase-local stack ───────────────────────────────────────────────────
log "Step 2: Starting Supabase-local stack ..."
# `supabase start` is idempotent — safe to re-run if already running.
supabase start

# ── 3. Apply all migrations via supabase db reset ─────────────────────────────
log "Step 3: Applying migrations via supabase db reset --no-seed ..."
# `supabase db reset` applies every migration in infra/supabase/migrations/
# in filename order, using the full Supabase Postgres (auth, pgsodium, etc.).
supabase db reset --no-seed
ok "Migrations applied"

# ── 4. Seed test user against Supabase-local port 54322 ──────────────────────
log "Step 4: Seeding smoke-goal test user ..."
TEST_USER_ID="$(
  PGHOST="${SUPABASE_PGHOST}" \
  PGPORT="${SUPABASE_PGPORT}" \
  PGUSER="${SUPABASE_PGUSER}" \
  PGPASSWORD="${SUPABASE_PGPASSWORD}" \
  PGDATABASE="${SUPABASE_PGDATABASE}" \
    "${ROOT}/scripts/seed-test-user.sh" | tail -n 1
)"
if [[ -z "${TEST_USER_ID}" ]]; then
  fail "seed-test-user.sh did not return a user id"
fi
ok "TEST_USER_ID=${TEST_USER_ID}"
export ROVA_TEST_USER_ID="${TEST_USER_ID}"

# ── 5. Export Supabase-local connection env vars ──────────────────────────────
log "Step 5: Exporting Supabase-local env vars from \`supabase status\` ..."
SUPABASE_STATUS_JSON="$(supabase status --output json)"
export SUPABASE_DATABASE_URL="postgresql://postgres:postgres@host.docker.internal:54322/postgres"
export SUPABASE_URL="http://host.docker.internal:54321"
export SUPABASE_ANON_KEY="$(echo "${SUPABASE_STATUS_JSON}" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('API',{}).get('anon_key','') or d.get('ANON_KEY','') or d.get('anon_key',''))")"
export SUPABASE_SERVICE_ROLE_KEY="$(echo "${SUPABASE_STATUS_JSON}" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('API',{}).get('service_role_key','') or d.get('SERVICE_ROLE_KEY','') or d.get('service_role_key',''))")"
ok "SUPABASE_DATABASE_URL=${SUPABASE_DATABASE_URL}"
ok "SUPABASE_URL=${SUPABASE_URL}"

# ── 6. Bring up core docker-compose stack ────────────────────────────────────
log "Step 6: Starting docker-compose stack ..."
ENV_FILE="${ROOT}/.env.local"
if [[ ! -f "${ENV_FILE}" ]]; then
  ENV_FILE="${ROOT}/.env.example"
  log "No .env.local found — using .env.example (set ANTHROPIC_API_KEY for real LLM calls)"
fi

docker compose \
  --project-directory "${ROOT}" \
  --env-file "${ENV_FILE}" \
  up --build --remove-orphans -d

# ── 7. Poll health endpoints ───────────────────────────────────────────────────
log "Step 7: Polling service health endpoints ..."
wait_for_url "rova-agent"   "${AGENT_URL}/health"
wait_for_url "rova-web"     "${WEB_URL}/api/health"
wait_for_url "litellm"      "${LITELLM_URL}/health/liveliness"
# Langfuse (observability) is not on the critical smoke path — skip.
# If ClickHouse is flaky locally (common on Docker Desktop/arm64), Langfuse
# may not become healthy; this does not affect agent execution correctness.
# wait_for_url "langfuse-web" "${LANGFUSE_URL}/api/public/health"

# ── 8. POST /goal — trigger smoke run ─────────────────────────────────────────
log "Step 8: Submitting smoke goal ..."
RESPONSE=$(curl -sf --max-time 10 \
  -X POST "${AGENT_URL}/goal" \
  -H "Content-Type: application/json" \
  -d "{\"user_id\": \"${TEST_USER_ID}\", \"prompt\": \"${TEST_PROMPT}\"}")

RUN_ID=$(echo "${RESPONSE}" | python3 -c "import sys,json; print(json.load(sys.stdin)['run_id'])" 2>/dev/null || true)
if [[ -z "${RUN_ID}" ]]; then
  fail "POST /goal did not return a run_id. Response: ${RESPONSE}"
fi
ok "Run submitted: run_id=${RUN_ID}"

# ── 9. Poll agent_runs until status='complete' ────────────────────────────────
log "Step 9: Waiting for run to complete (run_id=${RUN_ID}) ..."
DEADLINE=$(( $(date +%s) + GOAL_TIMEOUT ))
while true; do
  STATUS=$(docker exec supabase_db_social-agent psql \
    -U "${SUPABASE_PGUSER}" -d "${SUPABASE_PGDATABASE}" \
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

# ── 10. Verify agent_observations row exists ──────────────────────────────────
log "Step 10: Verifying agent_observations row ..."
OBS_COUNT=$(docker exec supabase_db_social-agent psql \
  -U "${SUPABASE_PGUSER}" -d "${SUPABASE_PGDATABASE}" \
  -t -c "SELECT COUNT(*) FROM agent_observations WHERE run_id='${RUN_ID}'::uuid" 2>/dev/null | tr -d ' \n')
if [[ "${OBS_COUNT}" -lt "1" ]]; then
  fail "Expected at least 1 agent_observations row for run_id=${RUN_ID}, got ${OBS_COUNT}"
fi
ok "agent_observations row present (count=${OBS_COUNT})"

# ── 11. Run pytest (unit + graph wiring tests) ─────────────────────────────────
log "Step 11: Running pytest in rova-agent/ ..."
(
  cd "${ROOT}/rova-agent"
  uv run pytest -q --tb=short tests/ 2>&1
)
ok "pytest passed"

# ── 11a. Smoke: TOOLS static collection ─────────────────────────────────────
log "Step 11a: Smoke-testing static TOOLS collection (T-P1v3) ..."
(
  cd "${ROOT}/rova-agent"
  uv run python "${ROOT}/scripts/smoke-react-agent.py" 2>&1
)
ok "TOOLS smoke passed"

# ── 11b. Smoke: B3 web tools (search + fetch + browse) ──────────────────────
# Added by T-P1v3-B3-web-rewrite per ADR-030 / Hard Rule 10.
# OFFLINE=1 skips live network calls (useful in CI without internet).
log "Step 11b: Smoke-testing B3 web tools (T-P1v3-B3) ..."
bash "${ROOT}/scripts/smoke-b3-tools.sh"
ok "B3 web tools smoke passed"

# ── 11c. Smoke: B4 memory + skill tools ─────────────────────────────────────
# Added by T-P1v3-B4 per ADR-030 / Hard Rule 10.
# Requires OPENAI_API_KEY + live DB. SKIP_DB=1 skips DB steps.
log "Step 11c: Smoke-testing B4 memory + skill tools (T-P1v3-B4) ..."
ROVA_TEST_USER_ID="${TEST_USER_ID}" bash "${ROOT}/scripts/smoke-b4-memory.sh"
ok "B4 memory tools smoke passed"

# ── 12. Run npm build in app/ ─────────────────────────────────────────────────
log "Step 12: Running npm run build in app/ ..."
(
  cd "${ROOT}/app"
  npm run build 2>&1 | tail -20
)
ok "npm run build passed"

# ── 13. Tear down ─────────────────────────────────────────────────────────────
log "Step 13: Tearing down stack ..."
docker compose \
  --project-directory "${ROOT}" \
  down -v --remove-orphans
supabase stop

ok "Stack torn down cleanly."
log "============================================================"
log "E2E smoke-goal flow: PASSED"
log "run_id=${RUN_ID}"
log "============================================================"
exit 0
