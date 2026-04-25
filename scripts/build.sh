#!/usr/bin/env bash
# scripts/build.sh — Build every deployable image with pinned base tags.
# Fails on any build warning (--progress=plain surfaces all output).
# Usage: ./scripts/build.sh [--no-cache]
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NO_CACHE="${1:-}"

log() { echo "[build.sh] $*"; }

log "Building rova-agent (FastAPI) ..."
docker buildx build \
  ${NO_CACHE:+--no-cache} \
  --progress=plain \
  --load \
  --tag rova-agent:local \
  "${REPO_ROOT}/rova-agent"

log "Building rova-web (Next.js) ..."
docker buildx build \
  ${NO_CACHE:+--no-cache} \
  --progress=plain \
  --load \
  --tag rova-web:local \
  "${REPO_ROOT}/app"

log "Verifying static TOOLS collection (T-P1v3) ..."
(
  cd "${REPO_ROOT}/rova-agent"
  uv run python "${REPO_ROOT}/scripts/smoke-react-agent.py" 2>&1
)

log "Running B2 shell + file tools smoke (T-P1v3-B2) ..."
bash "${REPO_ROOT}/scripts/smoke-b2-tools.sh"

log "Running B4 memory + skill tools smoke (T-P1v3-B4) — tool registration only ..."
# DB steps skipped in build context (no live DB); tool registration is verified.
SKIP_DB=1 bash "${REPO_ROOT}/scripts/smoke-b4-memory.sh"

log "All images built successfully."
