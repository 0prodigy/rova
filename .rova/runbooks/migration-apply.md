# Runbook — migration-apply

## When to use this runbook

Any task that needs Supabase / Postgres migrations applied against the local stack. `task_kind: migration-apply`.

## Known good path

The local Postgres is the Supabase-CLI-launched instance (container `supabase_db_social-agent`) listening on `localhost:54322` with creds `postgres / postgres`, db `postgres`.

For Phase-0 product migrations that live OUTSIDE `supabase/migrations/` (e.g. `products/<slug>/migrations/`), apply directly via `psql`:

```bash
PGPASSWORD=postgres psql \
  -h localhost -p 54322 -U postgres -d postgres \
  -v ON_ERROR_STOP=1 \
  -f products/<slug>/migrations/<NNN>_<name>.sql
```

`ON_ERROR_STOP=1` is load-bearing — without it psql swallows mid-script failures with exit 0.

The canonical Supabase-tracked migrations under `supabase/migrations/` still flow through `make migrate` (Supabase CLI). Do not move product migrations into that directory; they live alongside their product.

## Known failure modes & fixes

- **Settings layer rejects SUPABASE_DATABASE_URL on port 6543.** `rova-agent/src/rova_agent/settings.py` `must_not_be_transaction_pooler` raises if the URL ends in `:6543` (transaction pooler breaks asyncpg + LangGraph checkpointer). Use a direct connection URL — for local that's `postgresql://postgres:postgres@localhost:54322/postgres`; for cloud use the session pooler on `:5432`.
- **Worktree has no `.env` of its own.** Git worktrees do not inherit untracked files. Create a worktree-local `.env` with at least `SUPABASE_DATABASE_URL` before running anything. Do **not** copy `.env.local` from a sibling — that file may point at a cloud transaction pooler and fail the validator.
- **`gen_random_uuid()` "function does not exist".** On PG 13+ the function ships in core; on older PG you need `CREATE EXTENSION pgcrypto`. The local Supabase Postgres (PG 17) already has `pgcrypto` enabled — verify with `SELECT extname FROM pg_extension;` if in doubt.

## Last updated

2026-05-02
