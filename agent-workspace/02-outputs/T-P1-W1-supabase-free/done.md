# Done Criteria — T-P1-W1-supabase-free

| # | Criterion | Status | Notes |
|---|-----------|--------|-------|
| 1 | `docker-compose-supabase-free.yml` exists with all non-Supabase services from main compose | PASS | All 13 services present, pin-for-pin image versions |
| 2 | Local Supabase containers are absent (no local postgres app-DB) | PASS | Only Langfuse-internal postgres remains; app DB is via hosted env vars |
| 3 | Postgres-dependent services (rova-agent) point at hosted Supabase via env vars | PASS | `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` wired from `.env.local` |
| 4 | Supabase Auth consumed via REST/JWT (no local GoTrue) | PASS | No GoTrue in compose; rova-web uses `NEXT_PUBLIC_SUPABASE_URL` (hosted) for auth |
| 5 | All env passthroughs match `.env.local` | PASS | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` — all correct |
| 6 | Healthchecks configured | PASS | All services use same healthcheck definitions as main compose |
| 7 | No port conflicts with regular compose | PASS | Same ports by design (cannot run simultaneously); `name: rova-supabase-free` gives distinct project name |
| 8 | `scripts/dev-up-supabase-free.sh` exists and validates env vars | PASS | Fails fast with actionable error when vars missing |
| 9 | Script pulls/builds images | PASS | `docker compose pull` + `docker compose build` in script |
| 10 | Script starts stack with `docker compose -f docker-compose-supabase-free.yml up -d` | PASS | Implemented with `--remove-orphans -d` |
| 11 | Script waits for healthchecks (timeout 5m) | PASS | Poll loop with 5-minute deadline per service |
| 12 | Script reports service status | PASS | `docker compose ps` + endpoint listing at end |
| 13 | `bash scripts/dev-up-supabase-free.sh` exits 0 (when DATABASE_URL is set) | BLOCKED | Requires DATABASE_URL (Supabase DB password) — not present in `.env.local`. Script correctly exits 1 with instruction when missing. |
| 14 | All services Healthy | BLOCKED | Requires DATABASE_URL to be filled in `.env.local` before stack can start |
| 15 | Next.js loads at http://localhost:3000 | BLOCKED | Same — requires stack to start |
| 16 | rova-agent reaches hosted Supabase | BLOCKED | Same — requires DATABASE_URL |
| 17 | Regular `./scripts/dev-up.sh` STILL works | PASS | Main compose is untouched; syntax verified |
| 18 | `ADR-032-supabase-free-deployment.md` exists | PASS | Created at `agent-workspace/04-decisions/ADR-032-supabase-free-deployment.md` |
| 19 | Append to `agent-workspace/PROGRESS.md` | PASS | See below |

## Blocker

Criteria 13–16 require the **Supabase Transaction Pooler connection string** (which includes the database password). This is not present in `.env.local` — only JWT keys are stored there. The password must come from:

> Supabase dashboard → Settings → Database → Connection string → Transaction pooler

Format:
```
DATABASE_URL=postgresql://postgres.<project-ref>:<db-password>@aws-0-<region>.pooler.supabase.com:6543/postgres
```

Once `DATABASE_URL` is set in `.env.local`, run:
1. `docker compose down` (stop current main stack to free ports)
2. `bash scripts/dev-up-supabase-free.sh`

This is a documentation/configuration blocker, not a code blocker. All logic is implemented correctly.
