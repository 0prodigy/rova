#!/usr/bin/env bash
# scripts/apply-product-migrations.sh — iterate products/<slug>/migrations/*.sql
#
# Usage:
#   ./scripts/apply-product-migrations.sh                    # all products
#   ./scripts/apply-product-migrations.sh career-ops         # one product
#
# Reads SUPABASE_DATABASE_URL from env (load .env first if needed).
# Idempotent: every product migration uses CREATE...IF NOT EXISTS.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ -z "${SUPABASE_DATABASE_URL:-}" ]]; then
  if [[ -f "${REPO_ROOT}/.env" ]]; then
    set -a; source "${REPO_ROOT}/.env"; set +a
  fi
fi

if [[ -z "${SUPABASE_DATABASE_URL:-}" ]]; then
  echo "[apply-product-migrations] SUPABASE_DATABASE_URL is unset (load .env first)" >&2
  exit 1
fi

apply_one() {
  local slug="$1"
  # Convention: hyphenated slug → underscored directory name
  local dir_name="${slug//-/_}"
  local dir="${REPO_ROOT}/products/${dir_name}/migrations"
  if [[ ! -d "$dir" ]]; then
    echo "[apply-product-migrations] no migrations directory: $dir" >&2
    return 0
  fi
  shopt -s nullglob
  local files=( "$dir"/*.sql )
  shopt -u nullglob
  if (( ${#files[@]} == 0 )); then
    echo "[apply-product-migrations] no .sql files in $dir"
    return 0
  fi
  for f in "${files[@]}"; do
    echo "[apply-product-migrations] applying $f"
    psql "$SUPABASE_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"
  done
}

if [[ $# -ge 1 ]]; then
  apply_one "$1"
else
  shopt -s nullglob
  for d in "${REPO_ROOT}/products"/*/; do
    name="$(basename "$d")"
    # convention: directory name underscored; slug is hyphenated
    slug="${name//_/-}"
    apply_one "$slug"
  done
fi

echo "[apply-product-migrations] done"
