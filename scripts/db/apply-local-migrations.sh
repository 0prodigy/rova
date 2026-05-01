#!/usr/bin/env bash
# apply-local-migrations.sh — apply every supabase/migrations/*.sql against
# $SUPABASE_DATABASE_URL in order, one transaction per file. Idempotent: repeated runs
# are no-ops because every migration uses IF NOT EXISTS / ADD VALUE IF NOT EXISTS
# / DO $$ ... EXCEPTION WHEN duplicate_object NULL $$ patterns (ADR-034).
#
# Usage:
#   SUPABASE_DATABASE_URL='postgresql://...' ./scripts/db/apply-local-migrations.sh
set -euo pipefail

if [ -z "${SUPABASE_DATABASE_URL:-}" ]; then
  if [ -f .env.local ]; then
    # shellcheck disable=SC1091
    set -a; . .env.local; set +a
  fi
fi
: "${SUPABASE_DATABASE_URL:?SUPABASE_DATABASE_URL is required}"

MIGRATIONS_DIR="${MIGRATIONS_DIR:-supabase/migrations}"
if [ ! -d "$MIGRATIONS_DIR" ]; then
  echo "error: $MIGRATIONS_DIR not found" >&2
  exit 1
fi

shopt -s nullglob
files=( "$MIGRATIONS_DIR"/*.sql )
shopt -u nullglob
if [ ${#files[@]} -eq 0 ]; then
  echo "no migrations in $MIGRATIONS_DIR"
  exit 0
fi

CONTINUE_ON_ERROR="${CONTINUE_ON_ERROR:-0}"

echo "Applying ${#files[@]} migrations to $SUPABASE_DATABASE_URL"
fail_count=0
fail_files=()
for f in "${files[@]}"; do
  printf '  -> %s ... ' "$(basename "$f")"
  if psql "$SUPABASE_DATABASE_URL" -v ON_ERROR_STOP=1 -1 -q -f "$f" >/dev/null 2>/tmp/migrate.err; then
    echo ok
  else
    if [ "$CONTINUE_ON_ERROR" = "1" ]; then
      echo "WARN ($(head -1 /tmp/migrate.err))"
      fail_count=$((fail_count+1))
      fail_files+=("$(basename "$f")")
    else
      echo "FAIL"
      cat /tmp/migrate.err
      exit 1
    fi
  fi
done

if [ "$fail_count" -gt 0 ]; then
  echo "Done with $fail_count warning(s):"
  for f in "${fail_files[@]}"; do echo "    $f"; done
  exit 0
fi
echo "All migrations applied."
