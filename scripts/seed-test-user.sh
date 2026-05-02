#!/usr/bin/env bash
# scripts/seed-test-user.sh — Deterministic SQL seed for the smoke-goal test user.
# Idempotent: safe to re-run; uses ON CONFLICT DO NOTHING.
# Requires: SUPABASE_DATABASE_URL or POSTGRES_* env vars pointing to a running Postgres.
#
# Defaults to the Supabase-local Postgres on port 54322.
# Run `supabase start` + `supabase db reset --no-seed` before running this.
#
# Phase 2 Slice 2b: the seed UUID is generated fresh on each run unless
# ROVA_TEST_USER_ID is exported. The legacy hard-coded
# 00000000-0000-0000-0000-000000000001 was burned alongside bootstrap-dev-user.sh.
# Caller is expected to export the resulting id (echoed at the end) for
# downstream scripts (run-user-flow.sh reads ROVA_TEST_USER_ID).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

PGHOST="${PGHOST:-127.0.0.1}"
PGPORT="${PGPORT:-54322}"
PGUSER="${PGUSER:-postgres}"
PGPASSWORD="${PGPASSWORD:-postgres}"
PGDATABASE="${PGDATABASE:-postgres}"

# Test user identity. ROVA_TEST_USER_ID lets a caller pin the id (e.g. CI
# matrix); otherwise we mint a fresh uuid v4. The email is derived from the
# id so reruns with different ids don't collide on the unique-email index.
if [[ -n "${ROVA_TEST_USER_ID:-}" ]]; then
  TEST_USER_ID="${ROVA_TEST_USER_ID}"
else
  TEST_USER_ID="$(uuidgen | tr '[:upper:]' '[:lower:]')"
fi
TEST_USER_EMAIL="${ROVA_TEST_USER_EMAIL:-smoke-${TEST_USER_ID}@rova.test}"

log() { echo "[seed-test-user.sh] $*" >&2; }

log "Seeding smoke-goal test user (user_id=${TEST_USER_ID}) ..."

# Use docker exec -i to run psql inside the supabase postgres container
# with stdin forwarded (required for heredoc input).
# This avoids requiring psql to be installed on the host.
docker exec -i supabase_db_social-agent psql \
  -U "${PGUSER}" -d "${PGDATABASE}" \
  >&2 \
  <<SQL
-- Ensure auth.users row exists (Supabase-style).
DO \$do\$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema='auth' AND table_name='users') THEN
    INSERT INTO auth.users (id, email, created_at, updated_at, role, aud)
    VALUES (
      '${TEST_USER_ID}'::uuid,
      '${TEST_USER_EMAIL}',
      now(), now(),
      'authenticated', 'authenticated'
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;
END
\$do\$;

-- Public profile row (created by Supabase trigger normally)
INSERT INTO profiles (id, created_at, updated_at)
VALUES ('${TEST_USER_ID}'::uuid, now(), now())
ON CONFLICT (id) DO NOTHING;

SELECT 'Seed complete: user_id=${TEST_USER_ID}' AS status;
SQL

# Echo the id on stdout so callers can capture it:
#   export ROVA_TEST_USER_ID="$(scripts/seed-test-user.sh | tail -n1)"
echo "${TEST_USER_ID}"

log "Done."
