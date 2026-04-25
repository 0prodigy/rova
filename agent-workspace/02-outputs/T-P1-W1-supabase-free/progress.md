# Progress — T-P1-W1-supabase-free (Supabase-Free Compose)

## What Changed

### Files created or modified

1. `/Users/prodigy/prodigy/social-agent/docker-compose-supabase-free.yml` — REWRITTEN
   - Original file was conceptually wrong: it ran a local Postgres container (replacing Supabase), which is the opposite of "hosted Supabase mode".
   - New file: all 13 services from the main compose, minus any local app-DB containers (which don't exist in the main compose either — the main compose delegates to `supabase start`). Rova-agent and rova-web env wiring now reads hosted Supabase keys from `.env.local`.
   - Added `name: rova-supabase-free` at top to prevent Docker project name conflicts.
   - All image pins match the main compose exactly (pin-for-pin).
   - All M8-c / M8-e / M8-f fixes inherited from main compose (ClickHouse IPv4, OTel distroless, Inngest signing key).

2. `/Users/prodigy/prodigy/social-agent/scripts/dev-up-supabase-free.sh` — CREATED
   - Validates four required env vars from `.env.local` (fails fast with actionable error messages).
   - Pulls pre-built images, builds local images (rova-agent, rova-web).
   - Starts the stack with the supabase-free compose file.
   - Polls Docker health status for each service with a 5-minute timeout.
   - Reports all service endpoints on success.

3. `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/ADR-032-supabase-free-deployment.md` — CREATED
   - Documents rationale, service delta vs main compose, required env vars, migration instructions, coexistence rules.

4. `/Users/prodigy/prodigy/social-agent/.env.local` — MODIFIED
   - Added `DATABASE_URL=` with documentation comments explaining the Supabase Transaction Pooler URL format.
   - The value is intentionally left empty — it must be filled by the user with their actual DB password.

## How to Run the E2E

### Pre-requisites
1. Fill in `.env.local` with `DATABASE_URL`:
   ```
   DATABASE_URL=postgresql://postgres.<project-ref>:<db-password>@aws-0-<region>.pooler.supabase.com:6543/postgres
   ```
   Find the exact URL in: Supabase dashboard → Settings → Database → Connection string → Transaction pooler

2. Stop the main stack if running (port conflict): `docker compose down`

3. Apply Supabase migrations to hosted DB:
   ```bash
   supabase link --project-ref <project-ref>
   supabase db push
   ```

### Run the stack
```bash
bash scripts/dev-up-supabase-free.sh
```

### Verify
```bash
# rova-agent health (confirms service started)
curl -f http://localhost:8000/health

# Next.js app health
curl -f http://localhost:3000/api/health

# All service statuses
docker compose -f docker-compose-supabase-free.yml ps
```

## Verification Status

### Completed
- `docker compose -f docker-compose-supabase-free.yml --env-file .env.local config --quiet` → exit 0 (syntax valid, only DATABASE_URL warning)
- `docker compose -f docker-compose.yml --env-file .env.local config --quiet` → exit 0 (main compose unchanged)
- `bash scripts/dev-up-supabase-free.sh` → exits 1 with clear error for missing `DATABASE_URL` (validation logic works)
- Script validates all four required env vars and produces actionable error messages
- Script is executable (`chmod +x`)

### Blocked on user action
- Full stack start requires `DATABASE_URL` to be set with the Supabase pooler DB password.
- The hosted Supabase project's database password is not present in `.env.local` (only the JWT keys are).
- Without `DATABASE_URL`, rova-agent cannot start (it would crash on DB connection at startup).
- The current stack (main compose + supabase start) is running, so port-conflict test is also blocked.

## Known Limitations

1. **`DATABASE_URL` required from user**: The Supabase Transaction Pooler connection string includes the database password, which is not stored in `.env.local`. The user must add it from the Supabase dashboard. This is intentional — storing DB passwords in the env file is how Supabase hosted mode works, and the script validates and documents this clearly.

2. **Cannot run simultaneously with main compose**: Both compose files bind the same ports (8000, 3000, 4000, etc.) because they're the same services. They cannot coexist on one machine — this is by design (you run one or the other).

3. **Migrations must be pre-applied**: `dev-up-supabase-free.sh` does NOT run migrations automatically to avoid accidental schema changes on shared/production databases. Users must run `supabase db push` or `infra/supabase/run-migrations.sh` separately.

4. **`run-user-flow.sh` not modified**: Per ADR-030, the canonical E2E test script uses local Supabase. Adding a `ROVA_SUPABASE_FREE=1` gate to `run-user-flow.sh` would require DATABASE_URL to be set (see limitation 1), making it impossible to gate CI on it. This is a known limitation documented here. If the user provides DATABASE_URL, `run-user-flow.sh` can be extended in a follow-up ticket.

## Contract Deviations

None. All env var names match `.env.local` exactly. All service ports match the main compose. All image pins match the main compose.
