# Brief 10 — Supabase Schema Migrations

## Model + thinking level
Sonnet, standard thinking.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/12-data-model.md`
- `/Users/prodigy/prodigy/social-agent/app/src/lib/schema.sql`
- `/Users/prodigy/prodigy/social-agent/app/src/lib/migrations/*.sql` (001–004 for conventions)
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/008-billing-dual-gateway.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/005-memory-layer.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/agno-production-patterns-2026.md` §3
- `/Users/prodigy/prodigy/social-agent/PRINCIPLES.md` §3

## OSS inspiration
- Agno source (`agno.storage.postgres.PostgresStorage`, `agno.db.postgres.PostgresDb`) — mirror the DDL it would auto-create for schema `agno_sessions`. Cite https://github.com/agno-agi/agno .

## Scope
Write numbered SQL migration files 005–015 exactly as specified in `12-data-model.md`. Include:

- Enum type creation (idempotent).
- Table DDL + indexes + RLS + policies for our `public.*` agent tables (005–013).
- Materialised view `usage_monthly`.
- pgvector extension.
- pg_cron schedules for memory expiry + observation retention.
- `014_agno_storage.sql` — creates schema `agno_sessions` with `agno_agent_sessions`, `agno_team_sessions`, `agno_memories` (migration-locked per ADR-005; Agno runs with `auto_upgrade_schema=False` in prod). Include a header comment linking to Agno issue #2548 explaining the two-table split for agent vs team sessions.
- `015_subscription_tier_redesign.sql` — new enum `{launch, growth, scale}`, two-phase migration (add new column → UPDATE map from old → drop old → rename). Data-migration plan for `free` users (set NULL + `trial_eligible=true`).
- `013_subscription_extensions.sql` includes `processed_webhook_events` table.
- `run-migrations.sh` + `README.md`.

## Out of scope
- Changes to existing tables beyond migration 013 / 015.
- Data backfill for non-subscription rows.
- Supabase Auth schema edits.

## Files to create/modify
- NEW `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/005_agent_runs.sql`
- NEW `006_agent_observations.sql`
- NEW `007_agent_memory.sql`
- NEW `008_approval_queue.sql`
- NEW `009_usage_events.sql`
- NEW `010_guardrail_events.sql`
- NEW `011_prompt_versions.sql`
- NEW `012_platform_adapters_state.sql`
- NEW `013_subscription_extensions.sql`
- NEW `014_agno_storage.sql`
- NEW `015_subscription_tier_redesign.sql`
- NEW `/Users/prodigy/prodigy/social-agent/infra/supabase/run-migrations.sh`
- NEW `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/README.md`

## Contract
- All migrations idempotent.
- RLS on every `public.*` user-data table; `auth.uid() = user_id`.
- `agno_sessions.*` has **no RLS** — service-role-only; isolation at adapter layer (see ADR-005 / research §3).
- `platform_type` enum extended to include all 14 platforms.
- `usage_category` enum includes `meta_graph_call`, `scraper_call` for the new provider-registry categories.
- `subscription_tier` enum ends as `{launch, growth, scale}` — `free` removed.

## Definition of done
- [ ] Migrations apply cleanly against a fresh Supabase project.
- [ ] RLS policies tested with two users — cross-user SELECT returns 0 rows.
- [ ] Agno on the dev DB: `PostgresStorage(auto_upgrade_schema=True)` against an empty schema produces DDL identical to `014_agno_storage.sql` (CI diff test).
- [ ] Tier redesign: test row with `tier='pro'` maps to `'growth'`; `free` maps to NULL + `trial_eligible=true`.
- [ ] README documents run order + rollback.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/10-supabase-schema/log.md`
