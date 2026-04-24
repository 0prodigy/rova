# M8-a: Reconcile baseline migrations 001–004 with schema.sql

**Agent Type:** rova-implementer  
**Time Box:** 2h  
**Complexity:** M

## Goal

Audit baseline migrations 001–004 against the authoritative `app/src/lib/schema.sql`. Replace or verify each migration column-by-column. Identify any divergences in column names, types, constraints, defaults, or indexes.

## Context

M1–M7 created 4 baseline migrations (001–004) from FK error messages when the app first ran against Postgres. These were NOT derived from the authoritative schema.sql. Now that the stack is stable, we need to ensure the migrations match the schema snapshot exactly, or the gap will propagate into production.

## Files to Audit

1. `infra/supabase/migrations/001_initial_profiles.sql` — profiles table + indexes
2. `infra/supabase/migrations/002_social_accounts.sql` — social_accounts table + RLS
3. `infra/supabase/migrations/003_subscriptions.sql` — subscriptions + subscription_tier tables
4. `infra/supabase/migrations/004_add_zernio_api_key.sql` — zernio_api_key column (historical, keep as-is)
5. `app/src/lib/schema.sql` — the reference snapshot

## PLAN

1. **Read schema.sql** — extract the CREATE TABLE statements for profiles, social_accounts, subscriptions, subscription_tier
2. **Read each migration file** — line-by-line column comparison
3. **Document drift** — create a table: (migration file | CREATE TABLE | Columns | Drift? | Fix)
4. **If drift found:**
   - Rewrite the migration to match schema.sql exactly
   - Do NOT change the migration filename or numbering
   - Re-run the migration against a local Postgres to verify zero errors
   - Keep the migration idempotent (e.g., `CREATE TABLE IF NOT EXISTS`)
5. **If no drift:**
   - Document as "Verified, no changes needed"
6. **Update done.md** — add a row under M8-a with outcome

## Success Criteria

- [ ] All 4 migrations audited against schema.sql
- [ ] Drift documented (if any)
- [ ] Any divergent migration rewritten and tested locally
- [ ] `agent-workspace/02-outputs/T-P0/done.md` updated with outcome
- [ ] `git status` shows only modified migration files + done.md (if changes made)

## Notes

- Do NOT edit the migration filenames or numbers
- Keep migrations idempotent where possible (CREATE TABLE IF NOT EXISTS, ADD COLUMN IF NOT EXISTS)
- Historical migration 004 (zernio_api_key) is deprecated by migration 024 but must remain in the sequence
- If you encounter a validation error (psql won't accept the rewritten migration), escalate with the error + root cause

