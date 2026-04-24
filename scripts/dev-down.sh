#!/usr/bin/env bash
# scripts/dev-down.sh — Tear down the core OSS docker-compose stack.
# Data volumes are preserved by default; use --volumes to also wipe them.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

log() { echo "[dev-down.sh] $*"; }

EXTRA_FLAGS="${1:-}"
log "Stopping core stack ..."
docker compose \
  --project-directory "${REPO_ROOT}" \
  down ${EXTRA_FLAGS}

log "Stack stopped."
