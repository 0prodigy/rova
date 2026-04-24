# Supabase migrations — applying safely

## Symptoms
- `supabase db push` fails with "connection refused" / "SASL auth failed" / "no schema" errors.
- Agents fall into loops: (a) `supabase db push` → fail → (b) raw `psql` against the pooled URL → different error → (c) retry with direct URL → timeout → (d) start rewriting the migration because "schema must be wrong" — it isn't.
- Migration files in both `app/src/lib/migrations/` (legacy) AND `infra/supabase/migrations/` (current) causing double-application or drift.

## Root cause
Three orthogonal failure sources conflated:
1. **Wrong Postgres connection string.** Supabase gives you 3: direct (port 5432, only from allowlisted IPs), session pooler (port 5432, IPv4-friendly), transaction pooler (port 6543, IPv4-friendly but no prepared statements). CLI wants *direct* or *session pooler*; `asyncpg` prepared-statement code breaks on transaction pooler.
2. **Local vs linked project confusion.** `supabase db push` without a linked project tries to push to the local Docker Supabase. Without running `supabase link --project-ref <ref>` first, the CLI silently targets `localhost`.
3. **Schema path ambiguity.** `infra/supabase/migrations/` is the canonical path per `CLAUDE.md`. `app/src/lib/migrations/` contains the first 4 legacy migrations (001–004) that were applied directly via Supabase SQL editor. Do not re-apply them from the CLI.

## Exact working procedure

### Prereqs (once per laptop)
```bash
# Latest Supabase CLI (v2+)
brew install supabase/tap/supabase
supabase --version    # expect >= 2.0

# Auth
supabase login
```

### Link the repo to the project (once per clone)
```bash
cd /Users/prodigy/prodigy/social-agent
supabase link --project-ref <PROJECT_REF>
# Prompts for DB password — use the one stored in 1Password under "Rova Supabase DB"
```

### Apply migrations
```bash
# 1. Always inspect what the CLI thinks it will apply
supabase db diff --linked --schema public --schema agno_sessions

# 2. Apply the current migration set — only files in infra/supabase/migrations/
supabase db push --linked
# NOT --local unless you have docker supabase running

# 3. Verify with a smoke query (service-role JWT in .env)
curl -s "$SUPABASE_URL/rest/v1/agent_runs?select=id&limit=1" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"
# expect 200 + [] or array
```

### If `supabase db push` refuses because of drift
Do NOT rewrite migrations. Instead:
```bash
# 1. Snapshot current remote schema
supabase db dump --linked --schema public > /tmp/remote-snapshot.sql

# 2. Inspect diff manually
diff <(cat infra/supabase/migrations/*.sql) /tmp/remote-snapshot.sql | less

# 3. If remote has extra objects (e.g. from prior manual apply):
supabase migration repair --status applied <conflicting_version>
# then retry supabase db push --linked
```

### Adding a new migration
```bash
# Generates a timestamped file in infra/supabase/migrations/
supabase migration new <slug>
# Edit the file. NEVER edit an applied migration.
# To test locally:
supabase start   # spins up local docker supabase
supabase db reset   # applies ALL migrations to local
# Only after local passes:
supabase db push --linked
```

### Raw psql as last resort
```bash
# Session pooler URL from https://app.supabase.com/project/<ref>/settings/database
psql "postgresql://postgres.<ref>:<pw>@aws-0-us-east-1.pooler.supabase.com:5432/postgres" \
  -f infra/supabase/migrations/0XX-your-migration.sql
```

## Why this works
- The CLI's `--linked` flag removes the local-vs-remote ambiguity.
- Using session pooler (5432) means CLI tools and raw `psql` both work without prepared-statement surprises.
- `migration repair` tells the `supabase_migrations.schema_migrations` ledger "yes this was already applied" without re-running it — the fix for pre-CLI-era migrations.
- Generating new migrations via `supabase migration new` uses the timestamp format the CLI expects, so `db push` can order them correctly with the legacy `001_*`, `002_*` etc.

## Known gotchas
- **Do not** run migrations from `app/src/lib/migrations/` via the CLI — those were applied via the SQL editor in the pre-pivot era; their filenames don't match CLI-expected timestamp format and will confuse the ledger.
- **Do not** rewrite an already-applied migration to "fix" it — always write a new one that alters the prior state.
- **Do not** use the transaction pooler URL (port 6543) with Python services that use `asyncpg` prepared statements — silent failures.
- **Do not** `DROP TABLE` without a `_deleted_` shadow copy if the table has user data (GDPR + safety).
- RLS must be enabled on every new public-schema table. `supabase db lint` catches missing RLS.
