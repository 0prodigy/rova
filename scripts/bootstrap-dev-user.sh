#!/usr/bin/env bash
# bootstrap-dev-user.sh — one-time bootstrap of the dev user in profiles.
#
# When NODE_ENV != "production" and the dashboard cannot find a Supabase user,
# api/* fallbacks use this UUID. We seed it into profiles so RLS-bypassed
# inserts (via service-role client) still satisfy FKs.
#
# Usage:
#   ./scripts/bootstrap-dev-user.sh                # local Supabase
#   ./scripts/bootstrap-dev-user.sh --hosted       # apply to $SUPABASE_DATABASE_URL
set -euo pipefail

DEV_UUID="00000000-0000-0000-0000-000000000001"

SQL=$(cat <<EOF
-- Bootstrap dev user into auth.users (if possible) and profiles.
DO \$\$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema='auth' AND table_name='users') THEN
    INSERT INTO auth.users (
      id, instance_id, aud, role, email,
      encrypted_password, email_confirmed_at, created_at, updated_at,
      raw_app_meta_data, raw_user_meta_data, is_super_admin, is_sso_user
    )
    VALUES (
      '${DEV_UUID}'::uuid,
      '00000000-0000-0000-0000-000000000000'::uuid,
      'authenticated', 'authenticated',
      'dev@rova.local',
      crypt('dev-password', gen_salt('bf')),
      now(), now(), now(),
      '{"provider":"dev","providers":["dev"]}'::jsonb,
      '{}'::jsonb,
      false, false
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;
EXCEPTION WHEN others THEN NULL;
END \$\$;

INSERT INTO public.profiles (id, email, full_name)
VALUES ('${DEV_UUID}'::uuid, 'dev@rova.local', 'Rova Dev User')
ON CONFLICT (id) DO NOTHING;
EOF
)

if [[ "${1:-}" == "--hosted" ]]; then
  if [[ -z "${SUPABASE_DATABASE_URL:-}" ]]; then
    echo "SUPABASE_DATABASE_URL not set; source .env.local first." >&2
    exit 1
  fi
  echo "[bootstrap-dev-user] applying to hosted SUPABASE_DATABASE_URL"
  echo "$SQL" | psql "$SUPABASE_DATABASE_URL"
else
  echo "[bootstrap-dev-user] applying to local supabase_db_social-agent"
  echo "$SQL" | docker exec -i supabase_db_social-agent psql -U postgres -d postgres
fi

echo "[bootstrap-dev-user] dev user $DEV_UUID seeded."
