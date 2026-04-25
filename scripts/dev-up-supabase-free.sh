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
#       DATABASE_URL   (Supabase pooler connection string — see note below)
#
# DATABASE_URL format (Supabase Transaction Pooler):
#   postgresql://postgres.<project-ref>:<db-password>@aws-0-<region>.pooler.supabase.com:6543/postgres
#   Find it in: Supabase dashboard → Settings → Database → Connection string → Transaction pooler
#
# This file is governed by ADR-032. Do not add local Supabase containers here.
# ──────────────────────────────────────────────────────────────────────────────
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="${REPO_ROOT}/docker-compose-supabase-free.yml"
ENV_FILE="${REPO_ROOT}/.env.local"

TIMEOUT_MINUTES=5
POLL_INTERVAL=5

log()  { echo "[dev-up-supabase-free.sh] $*"; }
ok()   { echo "[dev-up-supabase-free.sh] OK: $*"; }
fail() { echo "[dev-up-supabase-free.sh] FAIL: $*" >&2; exit 1; }

# ── 1. Validate .env.local exists ────────────────────────────────────────────
if [[ ! -f "${ENV_FILE}" ]]; then
  fail ".env.local not found at ${ENV_FILE}. Copy .env.example and fill in your hosted Supabase credentials."
fi

# ── 2. Validate required env vars ────────────────────────────────────────────
log "Validating required env vars in .env.local ..."

# Source .env.local to check variables (use grep-based approach, not source, for safety)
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
  "Your Supabase publishable (anon) key. Find it in: Supabase dashboard → Settings → API."

check_var "SUPABASE_SERVICE_ROLE_KEY" \
  "Your Supabase service role key. Find it in: Supabase dashboard → Settings → API."

check_var "DATABASE_URL" \
  "Supabase Transaction Pooler connection string.
  Format: postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres
  Find it in: Supabase dashboard → Settings → Database → Connection string → Transaction pooler"

# ── 3. Pull latest images / build local images ────────────────────────────────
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

# ── 4. Start the stack ────────────────────────────────────────────────────────
log "Starting Rova stack (hosted-Supabase mode) ..."
docker compose \
  -f "${COMPOSE_FILE}" \
  --project-directory "${REPO_ROOT}" \
  --env-file "${ENV_FILE}" \
  up --remove-orphans -d

# ── 5. Wait for healthchecks (poll Docker health status) ─────────────────────
log "Waiting for services to become healthy (timeout: ${TIMEOUT_MINUTES}m) ..."

DEADLINE=$(( $(date +%s) + TIMEOUT_MINUTES * 60 ))

wait_for_service() {
  local service="$1"
  local compose_project="rova-supabase-free"
  log "  Waiting for ${service} ..."
  while true; do
    # Query Docker for the health status of the container
    HEALTH=$(docker inspect \
      --format='{{.State.Health.Status}}' \
      "${compose_project}-${service}-1" 2>/dev/null || echo "not_found")

    case "${HEALTH}" in
      healthy)
        ok "  ${service} is healthy"
        return 0
        ;;
      not_found)
        # Container not started yet — wait
        ;;
      unhealthy)
        log "  WARNING: ${service} is unhealthy (may recover — continuing to wait)"
        ;;
      none|"")
        # Container has no healthcheck configured (playwright-worker, otel-collector)
        RUNNING=$(docker inspect \
          --format='{{.State.Status}}' \
          "${compose_project}-${service}-1" 2>/dev/null || echo "not_found")
        if [[ "${RUNNING}" == "running" ]]; then
          ok "  ${service} is running (no healthcheck)"
          return 0
        fi
        ;;
    esac

    if (( $(date +%s) >= DEADLINE )); then
      fail "${service} did not become healthy within ${TIMEOUT_MINUTES} minutes.
  Run: docker compose -f docker-compose-supabase-free.yml logs ${service}"
    fi

    sleep "${POLL_INTERVAL}"
  done
}

# Services with healthchecks (wait for healthy)
for svc in redis inngest-dev litellm langfuse-postgres langfuse-clickhouse langfuse-web langfuse-worker envoy-egress rova-agent rova-web; do
  wait_for_service "${svc}"
done

# Services that run but have no standard healthcheck (just check running)
for svc in langfuse-minio otel-collector playwright-worker; do
  wait_for_service "${svc}"
done

# ── 6. Report service status ──────────────────────────────────────────────────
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
