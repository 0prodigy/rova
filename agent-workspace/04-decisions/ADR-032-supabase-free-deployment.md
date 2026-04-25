# ADR-032 — Hosted-Supabase deployment mode (supabase-free compose)

**Status:** ACCEPTED — 2026-04-25.
**Owner:** rova-planner.
**Implements:** ADR-030 §"Phase targets" — "any VPS + self-hosted Supabase-compat / managed Supabase" is the listed production target for P0+.

## Context

ADR-030 established that production targets include managed Supabase as an opt-in alternative to running the local Supabase CLI stack. The default `docker-compose.yml` requires `supabase start` (local Supabase CLI) before spinning up the rest of the stack — this works for development but creates friction for:

1. **Users with existing hosted Supabase projects** who do not want to run a local Supabase stack.
2. **Staging / production environments** where the app DB is a managed Supabase project.
3. **CI runs** that target a test Supabase project (avoiding `supabase start` in CI).

## Decision

Provide a second compose file — `docker-compose-supabase-free.yml` — that runs the entire Rova stack (all non-Supabase services) pointing at an externally-managed Supabase project via env vars. A convenience script `scripts/dev-up-supabase-free.sh` validates the required env vars and brings the stack up.

### What this file is NOT

- It is **not** a replacement for the local Supabase stack (the main `docker-compose.yml` + `supabase start` workflow remains canonical for development and CI smoke tests).
- It is **not** a stripped-down stack. All services present in the main compose are included.
- It is **not** a paid-vendor path — hosted Supabase has a free tier. No paid vendor appears on the required path (PRINCIPLES.md §1 core-path invariant upheld).

### Service delta vs main compose

| Service | Main compose | Supabase-free compose | Note |
|---------|-------------|----------------------|------|
| Local Supabase (postgres, studio, kong, GoTrue, etc.) | External (`supabase start`) | None — uses hosted | Key difference |
| `redis` | Included | Included | Same |
| `inngest-dev` | Included | Included | Same |
| `litellm` | Included | Included | Same |
| `langfuse-postgres` | Included | Included | Langfuse-internal DB, not the app DB |
| `langfuse-clickhouse` | Included | Included | Same |
| `langfuse-minio` | Included | Included | Same |
| `langfuse-web` | Included | Included | Same |
| `langfuse-worker` | Included | Included | Same |
| `otel-collector` | Included | Included | Same |
| `envoy-egress` | Included | Included | Same |
| `playwright-worker` | Included | Included | Same |
| `rova-agent` | Included | Included | App DB env wiring differs |
| `rova-web` | Included | Included | Supabase URL/key env wiring differs |

**Key env wiring differences for `rova-agent`:**
- `DATABASE_URL` — must be set in `.env.local` as the Supabase Transaction Pooler URL (not `host.docker.internal:54322`).
- `SUPABASE_URL` — reads `${NEXT_PUBLIC_SUPABASE_URL}` from `.env.local`.
- `SUPABASE_ANON_KEY` — reads `${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}` from `.env.local`.
- `SUPABASE_SERVICE_ROLE_KEY` — reads `${SUPABASE_SERVICE_ROLE_KEY}` from `.env.local`.

**Key env wiring differences for `rova-web`:**
- `NEXT_PUBLIC_SUPABASE_URL` — reads from `.env.local` (hosted URL).
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — reads from `.env.local`.
- `SUPABASE_SERVICE_ROLE_KEY` — reads from `.env.local`.

## Required env vars

The following must be present in `.env.local` before running `dev-up-supabase-free.sh`:

| Variable | Where to find it | Description |
|----------|-----------------|-------------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase dashboard → Settings → API | Hosted project URL, e.g. `https://<ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase dashboard → Settings → API | Anon / publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase dashboard → Settings → API | Service role key (server-side only) |
| `DATABASE_URL` | Supabase dashboard → Settings → Database → Connection string → Transaction pooler | Format: `postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres` |

All other env vars are optional (LLM keys, Langfuse keys, Inngest keys) and have sensible defaults for local dev.

## Migrations

When using hosted Supabase, migrations must be applied to the hosted database before the stack starts. Two options:

1. **Supabase CLI linked mode (recommended):**
   ```bash
   supabase link --project-ref <your-ref>
   supabase db push
   ```

2. **Direct psql (alternative):**
   ```bash
   DATABASE_URL="<your-pooler-url>" bash infra/supabase/run-migrations.sh
   ```

`dev-up-supabase-free.sh` does NOT apply migrations automatically — this is intentional to avoid accidental schema changes on shared/production databases.

## Verification command

```bash
# Bring up the stack
bash scripts/dev-up-supabase-free.sh

# Verify rova-agent health (confirms service started)
curl -f http://localhost:8000/health

# Verify Next.js app loads
curl -f http://localhost:3000/api/health

# View all service statuses
docker compose -f docker-compose-supabase-free.yml ps
```

## Coexistence with main compose

The two compose files use distinct Docker project names (`rova` vs `rova-supabase-free`) so their containers don't collide by name. However, **both files bind the same ports** (8000, 3000, 4000, 3002, 8288, etc.) because they provide the same services — they cannot run simultaneously on the same machine.

The shared volume names (`redis_data`, `langfuse_pg_data`, etc.) are intentional: switching between modes preserves Langfuse tracing data.

## Consequences

- `scripts/dev-up-supabase-free.sh` is the canonical entry point for hosted-Supabase mode.
- The main `scripts/dev-up.sh` and `scripts/run-user-flow.sh` are NOT modified — local Supabase remains the canonical dev/CI path.
- `DATABASE_URL` becomes a required env var for hosted-Supabase mode. `dev-up-supabase-free.sh` fails loudly if it is not set.
- `rova-agent` requires `DATABASE_URL` to point at a Supabase Transaction Pooler URL (not Session Pooler) because LangGraph checkpointer uses prepared statements.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is used instead of the legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY` key name to match the current `.env.local` convention.

## Alternatives considered

1. **Single compose file with env-gated Supabase services.** Rejected — compose `profiles:` would work, but the Supabase local containers (`supabase/postgres`, `supabase/studio`, etc.) are not part of this compose file at all (they're managed by the Supabase CLI). No local Supabase services exist in the main compose for the profile toggle to apply to.

2. **Modify `scripts/dev-up.sh` to detect `.env.local` and skip `supabase start`.** Rejected — this mixes the two modes in one script, increasing failure surface. A separate script makes the intent explicit.

3. **Remove the main compose and make all users set DATABASE_URL.** Rejected — the local Supabase stack is required for `supabase db reset --no-seed` in CI and for offline development.

## References

- `docker-compose-supabase-free.yml`
- `scripts/dev-up-supabase-free.sh`
- ADR-030: Deployment doctrine — names managed Supabase as a P0 production target.
- ADR-022: Envoy egress deny-all — all outbound traffic including Supabase APIs routes through Envoy.
- PRINCIPLES.md §1: Core-path invariant — hosted Supabase is a free-tier option; no paid vendor required.
