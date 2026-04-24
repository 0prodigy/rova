#!/usr/bin/env bash
# scripts/dev-up.sh — Bring up the core OSS docker-compose stack for local dev.
# Copies .env.example to .env.local if no .env.local exists yet.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

log() { echo "[dev-up.sh] $*"; }

if [[ ! -f "${REPO_ROOT}/.env.local" ]]; then
  log "No .env.local found — copying .env.example as starting point."
  cp "${REPO_ROOT}/.env.example" "${REPO_ROOT}/.env.local"
  log "Edit .env.local and set at least ANTHROPIC_API_KEY, then re-run."
  exit 1
fi

log "Starting core stack ..."
docker compose \
  --project-directory "${REPO_ROOT}" \
  --env-file "${REPO_ROOT}/.env.local" \
  up --build --remove-orphans -d

log "Stack is up. Use 'docker compose ps' to check service health."
log "Run './scripts/run-user-flow.sh' for the full E2E smoke test."
