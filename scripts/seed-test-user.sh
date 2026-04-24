#!/usr/bin/env bash
# scripts/seed-test-user.sh — Deterministic SQL seed for the smoke-goal test user.
# Idempotent: safe to re-run; uses ON CONFLICT DO NOTHING.
# Requires: DATABASE_URL or POSTGRES_* env vars pointing to a running Postgres.
#
# Defaults to the Supabase-local Postgres on port 54322.
# Run `supabase start` + `supabase db reset --no-seed` before running this.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

PGHOST="${PGHOST:-127.0.0.1}"
PGPORT="${PGPORT:-54322}"
PGUSER="${PGUSER:-postgres}"
PGPASSWORD="${PGPASSWORD:-postgres}"
PGDATABASE="${PGDATABASE:-postgres}"

# Fixed UUIDs for reproducibility in smoke tests
TEST_USER_ID="00000000-0000-0000-0000-000000000001"
TEST_USER_EMAIL="smoke@rova.test"

log() { echo "[seed-test-user.sh] $*"; }

log "Seeding smoke-goal test user (user_id=${TEST_USER_ID}) ..."

# Use docker exec to run psql inside the supabase postgres container
# This avoids requiring psql to be installed on the host.
docker exec supabase_db_social-agent psql \
  -U "${PGUSER}" -d "${PGDATABASE}" \
  <<SQL
-- Ensure auth.users row exists (Supabase-style). In local Supabase dev
-- auth.users is managed by GoTrue; in vanilla Postgres we create a stub.
DO \$\$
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
\$\$;

-- Public profile row (created by Supabase trigger normally)
INSERT INTO profiles (id, created_at, updated_at)
VALUES ('${TEST_USER_ID}'::uuid, now(), now())
ON CONFLICT (id) DO NOTHING;

SELECT 'Seed complete: user_id=${TEST_USER_ID}' AS status;
SQL

log "Done."
