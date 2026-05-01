#!/usr/bin/env bash
# scripts/dev-up-supabase-free.sh — Start the Rova stack in hosted-Supabase mode.
#
# Usage:
#   bash scripts/dev-up-supabase-free.sh
#
# Prerequisites:
#   - Docker daemon running
#   - .env.local containing:
#       NEXT_PUBLIC_SUPABASE_URL
#       NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
#       SUPABASE_SERVICE_ROLE_KEY
#       SUPABASE_DATABASE_URL   (Supabase session-pooler connection string -- see note below)
#
# SUPABASE_DATABASE_URL format (Supabase Session Pooler -- port 5432, NOT 6543):
#   postgresql://postgres.<project-ref>:<db-password>@aws-1-<region>.pooler.supabase.com:5432/postgres
#   Find it in: Supabase dashboard -> Settings -> Database -> Connection string -> Session pooler
#   The transaction pooler (:6543) breaks asyncpg + LangGraph checkpointer.
#
# This file is governed by ADR-032. Do not add local Supabase containers here.
# ----------------------------------------------------------------------------
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="${REPO_ROOT}/docker-compose-supabase-free.yml"
ENV_FILE="${REPO_ROOT}/.env.local"

TIMEOUT_MINUTES=5
POLL_INTERVAL=5

log()  { echo "[dev-up-supabase-free.sh] $*"; }
ok()   { echo "[dev-up-supabase-free.sh] OK: $*"; }
fail() { echo "[dev-up-supabase-free.sh] FAIL: $*" >&2; exit 1; }

# -- 1. Validate .env.local exists -------------------------------------------
if [[ ! -f "${ENV_FILE}" ]]; then
  fail ".env.local not found at ${ENV_FILE}. Copy .env.example and fill in your hosted Supabase credentials."
fi

# -- 2. Validate required env vars -------------------------------------------
log "Validating required env vars in .env.local ..."

check_var() {
  local var="$1"
  local description="$2"
  local value
  value="$(grep -E "^${var}=" "${ENV_FILE}" | head -1 | cut -d= -f2- | tr -d '"' | tr -d "'")"
  if [[ -z "${value}" || "${value}" == "your_"* ]]; then
    fail "Missing or placeholder value for ${var} in .env.local.
  ${description}"
  fi
  ok "${var} is set"
}

check_var "NEXT_PUBLIC_SUPABASE_URL" \
  "Your hosted Supabase project URL. Example: https://<ref>.supabase.co"

check_var "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" \
  "Your Supabase publishable (anon) key. Find it in: Supabase dashboard -> Settings -> API."

check_var "SUPABASE_SERVICE_ROLE_KEY" \
  "Your Supabase service role key. Find it in: Supabase dashboard -> Settings -> API."

check_var "SUPABASE_DATABASE_URL" \
  "Supabase Session Pooler connection string (port 5432, NOT 6543).
  Format: postgresql://postgres.<ref>:<password>@aws-1-<region>.pooler.supabase.com:5432/postgres
  Find it in: Supabase dashboard -> Settings -> Database -> Connection string -> Session pooler"

# -- 3. Pull latest images / build local images --------------------------------
log "Pulling pre-built images (may take a moment on first run) ..."
docker compose \
  -f "${COMPOSE_FILE}" \
  --project-directory "${REPO_ROOT}" \
  --env-file "${ENV_FILE}" \
  pull --ignore-pull-failures --quiet 2>&1 || true

log "Building local images (rova-agent, rova-web) ..."
docker compose \
  -f "${COMPOSE_FILE}" \
  --project-directory "${REPO_ROOT}" \
  --env-file "${ENV_FILE}" \
  build --quiet

# -- 4. Start the stack --------------------------------------------------------
log "Starting Rova stack (hosted-Supabase mode) ..."
docker compose \
  -f "${COMPOSE_FILE}" \
  --project-directory "${REPO_ROOT}" \
  --env-file "${ENV_FILE}" \
  up --remove-orphans -d

# -- 5. Wait for healthchecks via docker compose ps ---------------------------
# Uses `docker compose ps` to query by SERVICE name -- avoids container_name
# assumptions and works regardless of how Docker names the containers.
log "Waiting for services to become healthy (timeout: ${TIMEOUT_MINUTES}m) ..."

DEADLINE=$(( $(date +%s) + TIMEOUT_MINUTES * 60 ))

# Get health status for a service by SERVICE name (not container name)
get_health() {
  local service="$1"
  docker compose \
    -f "${COMPOSE_FILE}" \
    --project-directory "${REPO_ROOT}" \
    --env-file "${ENV_FILE}" \
    ps --format "{{.Service}}\t{{.Health}}" 2>/dev/null \
    | awk -v svc="${service}" '$1 == svc {print $2; found=1} END {if (!found) print ""}'
}

get_status() {
  local service="$1"
  docker compose \
    -f "${COMPOSE_FILE}" \
    --project-directory "${REPO_ROOT}" \
    --env-file "${ENV_FILE}" \
    ps --format "{{.Service}}\t{{.Status}}" 2>/dev/null \
    | awk -v svc="${service}" '$1 == svc {$1=""; print; found=1} END {if (!found) print ""}'
}

wait_healthy() {
  local service="$1"
  log "  Waiting for ${service} ..."
  while true; do
    HEALTH=$(get_health "${service}")

    case "${HEALTH}" in
      healthy)
        ok "  ${service} is healthy"
        return 0
        ;;
      unhealthy)
        log "  WARNING: ${service} is unhealthy (may recover -- continuing to wait)"
        ;;
      starting|"")
        # Still starting or not visible yet -- keep waiting
        ;;
    esac

    if (( $(date +%s) >= DEADLINE )); then
      fail "${service} did not become healthy within ${TIMEOUT_MINUTES} minutes.
  Run: docker compose -f docker-compose-supabase-free.yml logs ${service}"
    fi

    sleep "${POLL_INTERVAL}"
  done
}

wait_running() {
  local service="$1"
  log "  Waiting for ${service} to start ..."
  while true; do
    STATUS=$(get_status "${service}")
    if echo "${STATUS}" | grep -qiE "running|Up"; then
      ok "  ${service} is running"
      return 0
    fi

    if (( $(date +%s) >= DEADLINE )); then
      fail "${service} did not start within ${TIMEOUT_MINUTES} minutes.
  Run: docker compose -f docker-compose-supabase-free.yml logs ${service}"
    fi

    sleep "${POLL_INTERVAL}"
  done
}

# Services expected to reach "healthy" state (have healthchecks that return healthy)
for svc in redis inngest-dev litellm langfuse-postgres langfuse-clickhouse langfuse-web langfuse-worker envoy-egress rova-agent rova-web; do
  wait_healthy "${svc}"
done

# Services that run but may not have a standard healthcheck
for svc in langfuse-minio otel-collector playwright-worker; do
  wait_running "${svc}"
done

# -- 6. Report service status -------------------------------------------------
log ""
log "============================================================"
log "All services healthy. Stack status:"
log "============================================================"
docker compose \
  -f "${COMPOSE_FILE}" \
  --project-directory "${REPO_ROOT}" \
  --env-file "${ENV_FILE}" \
  ps

log ""
log "Service endpoints:"
log "  rova-agent  : http://localhost:8000/health"
log "  rova-web    : http://localhost:3000"
log "  litellm     : http://localhost:4000/health/liveliness"
log "  langfuse    : http://localhost:3002"
log "  inngest     : http://localhost:8288"
log ""
log "To stop: docker compose -f docker-compose-supabase-free.yml down"
log "To view logs: docker compose -f docker-compose-supabase-free.yml logs -f"
log "============================================================"
