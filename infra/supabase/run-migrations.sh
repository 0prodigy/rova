#!/usr/bin/env bash
# =============================================================================
# run-migrations.sh — Apply Rova Supabase migrations in order
#
# Usage:
#   SUPABASE_DATABASE_URL="postgresql://..." ./run-migrations.sh [--dry-run] [--from 005]
#
# Environment:
#   SUPABASE_DATABASE_URL  — required unless SUPABASE_DB_URL is set
#   SUPABASE_DB_URL — alternative to SUPABASE_DATABASE_URL
#   DRY_RUN       — set to '1' to print SQL without executing
#
# Requires: psql (PostgreSQL client)
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATIONS_DIR="${SCRIPT_DIR}/migrations"

# ── Resolve DB URL ────────────────────────────────────────────────────────────
DB_URL="${SUPABASE_DATABASE_URL:-${SUPABASE_DB_URL:-}}"
if [[ -z "${DB_URL}" ]]; then
  echo "ERROR: SUPABASE_DATABASE_URL or SUPABASE_DB_URL must be set." >&2
  exit 1
fi

# ── CLI flags ─────────────────────────────────────────────────────────────────
DRY_RUN="${DRY_RUN:-0}"
FROM_MIGRATION="${1:-}"

# Parse --dry-run and --from flags
for arg in "$@"; do
  case "${arg}" in
    --dry-run) DRY_RUN=1 ;;
    --from=*)  FROM_MIGRATION="${arg#--from=}" ;;
  esac
done

# ── Migration files in order ──────────────────────────────────────────────────
# Legacy migrations live in app/src/lib/migrations/ (001–004).
# New migrations live here (005–015+).
LEGACY_DIR="${SCRIPT_DIR}/../../app/src/lib/migrations"

ALL_MIGRATIONS=(
  "${LEGACY_DIR}/001_add_insights_columns.sql"
  "${LEGACY_DIR}/002_add_instagram_facebook.sql"
  "${LEGACY_DIR}/003_subscriptions.sql"
  "${LEGACY_DIR}/004_add_zernio_api_key.sql"
  "${MIGRATIONS_DIR}/005_agent_runs.sql"
  "${MIGRATIONS_DIR}/006_agent_observations.sql"
  "${MIGRATIONS_DIR}/007_agent_memory.sql"
  "${MIGRATIONS_DIR}/008_approval_queue.sql"
  "${MIGRATIONS_DIR}/009_usage_events.sql"
  "${MIGRATIONS_DIR}/010_guardrail_events.sql"
  "${MIGRATIONS_DIR}/011_prompt_versions.sql"
  "${MIGRATIONS_DIR}/012_platform_adapters_state.sql"
  "${MIGRATIONS_DIR}/013_subscription_extensions.sql"
  "${MIGRATIONS_DIR}/014_agno_storage.sql"
  "${MIGRATIONS_DIR}/015_subscription_tier_redesign.sql"
  "${MIGRATIONS_DIR}/016_add_razorpay_subscription_id.sql"
  "${MIGRATIONS_DIR}/017_platform_waitlist.sql"
  "${MIGRATIONS_DIR}/018_goals_redesign.sql"
  "${MIGRATIONS_DIR}/019_agent_engine_wiring.sql"
  "${MIGRATIONS_DIR}/020_approval_queue_optional_run.sql"
  "${MIGRATIONS_DIR}/021_agent_questions.sql"
  "${MIGRATIONS_DIR}/022_media_assets.sql"
  "${MIGRATIONS_DIR}/023_agent_runs_obs_extension.sql"
  "${MIGRATIONS_DIR}/024_zernio_rip.sql"
  "${MIGRATIONS_DIR}/025_langgraph_checkpointer.sql"
  "${MIGRATIONS_DIR}/026_generic_engine_v2.sql"
)

# ── Apply migrations ──────────────────────────────────────────────────────────
echo "=== Rova migration runner ==="
echo "DB: ${DB_URL%%@*}@***"
echo "Migrations dir: ${MIGRATIONS_DIR}"
echo ""

APPLIED=0
SKIPPED=0

for migration in "${ALL_MIGRATIONS[@]}"; do
  filename="$(basename "${migration}")"
  prefix="${filename%%_*}"  # e.g. "005"

  # --from flag: skip migrations with prefix < FROM_MIGRATION
  if [[ -n "${FROM_MIGRATION}" && "${prefix}" < "${FROM_MIGRATION}" ]]; then
    echo "  SKIP  ${filename}  (before --from=${FROM_MIGRATION})"
    SKIPPED=$((SKIPPED + 1))
    continue
  fi

  if [[ ! -f "${migration}" ]]; then
    echo "  WARN  ${filename}  (file not found, skipping)"
    SKIPPED=$((SKIPPED + 1))
    continue
  fi

  if [[ "${DRY_RUN}" == "1" ]]; then
    echo "  DRY   ${filename}"
    cat "${migration}"
    echo ""
  else
    echo -n "  APPLY ${filename} ... "
    if psql "${DB_URL}" -f "${migration}" --single-transaction -v ON_ERROR_STOP=1 -q 2>&1; then
      echo "OK"
      APPLIED=$((APPLIED + 1))
    else
      echo "FAILED"
      echo "ERROR: migration ${filename} failed. Halting." >&2
      exit 1
    fi
  fi
done

echo ""
echo "=== Done: ${APPLIED} applied, ${SKIPPED} skipped ==="
