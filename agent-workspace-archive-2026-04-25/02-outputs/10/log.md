# Agent 10 — Supabase Schema Migrations — Progress Log

## 2026-04-18T00:00 — Reading complete

Read all required docs:
- `01-briefs/10-supabase-schema.md`
- `PRINCIPLES.md`
- `04-decisions/000-decision-updates-2026-04-18.md`
- `00-plan/12-data-model.md`
- `04-decisions/005-memory-layer.md`
- `04-decisions/009-trace-schema.md`
- `04-decisions/006-platform-adapter-pattern.md`
- `04-decisions/008-billing-dual-gateway.md`
- `05-research/agno-production-patterns-2026.md`
- `app/src/lib/schema.sql` (existing)
- `app/src/lib/migrations/001-004` (existing)

Key decisions noted:
- subscription_tier redesign: free→NULL+trial_eligible, starter→launch, pro→growth, business→scale
- agno_sessions schema: migration-locked (auto_upgrade_schema=False in prod), no RLS
- pgvector 768-dim HNSW + IVFFlat on agent_memory_long
- billing_provider enum: razorpay | stripe
- platform_type extended to 14 platforms

## 2026-04-18T00:30 — Migrations written

All 11 new migration files created in `infra/supabase/migrations/`:

| File | Tables / changes |
|------|-----------------|
| `005_agent_runs.sql` | agent_runs, agent_steps + agent_goal_type, agent_run_status enums |
| `006_agent_observations.sql` | agent_observations (ADR-009 triples, FTS index on thought) |
| `007_agent_memory.sql` | agent_memory_short, agent_memory_long (pgvector 768-dim, HNSW+IVFFlat) |
| `008_approval_queue.sql` | approval_queue + approval_action_type, approval_status enums |
| `009_usage_events.sql` | usage_events, usage_monthly (materialized view) + usage_category enum |
| `010_guardrail_events.sql` | guardrail_events + guardrail_category enum |
| `011_prompt_versions.sql` | prompt_versions |
| `012_platform_adapters_state.sql` | platform_adapter_state; social_accounts extensions; 8 more platform_type values |
| `013_subscription_extensions.sql` | subscriptions + profiles extensions; billing_provider enum; processed_webhook_events |
| `014_agno_storage.sql` | agno_sessions schema + agno_agent_sessions, agno_team_sessions, agno_memories |
| `015_subscription_tier_redesign.sql` | Enum swap free/starter/pro/business → launch/growth/scale; data migration |

Also created:
- `infra/supabase/run-migrations.sh` — shell runner for all 15 migrations
- `infra/supabase/migrations/README.md` — run order, rollback, RLS summary

## 2026-04-18T01:00 — E2E test written

File: `infra/supabase/migrations/__tests__/migrations.e2e.test.sql`

17 tests:
1. pgvector extension enabled
2. All 11 new public tables exist
3. agno_sessions schema + 3 tables exist
4. agno_sessions has 0 RLS policies (service-role-only)
5. RLS enabled on all 11 user-data tables
6. agent_goal_type enum values
7. subscription_tier = {launch,growth,scale}, no free/starter/pro/business
8. usage_category includes meta_graph_call + scraper_call
9. agent_memory_long has vector(768) + HNSW index
10. Key FK chains valid (7 checks)
11. Data migration mapping (launch/growth/scale casts)
12. billing_provider enum = {razorpay, stripe}
13. processed_webhook_events PK = (provider, event_id)
14. profiles has 6 new columns
15. social_accounts has provider_overrides
16. usage_monthly materialized view exists
17. platform_type includes 6 new values

Test format: plain SQL DO blocks; psql exits non-zero on any RAISE EXCEPTION.
Run: `psql "$DATABASE_URL" -f migrations/__tests__/migrations.e2e.test.sql`

## 2026-04-18T01:15 — schema.sql regenerated + CLAUDE.md updated

- `app/src/lib/schema.sql`: full merged schema showing final post-migration state
- `CLAUDE.md` Tables section: updated with all 19 new/modified tables + agno_sessions tables

## Final file list

### New files
- `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/005_agent_runs.sql`
- `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/006_agent_observations.sql`
- `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/007_agent_memory.sql`
- `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/008_approval_queue.sql`
- `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/009_usage_events.sql`
- `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/010_guardrail_events.sql`
- `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/011_prompt_versions.sql`
- `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/012_platform_adapters_state.sql`
- `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/013_subscription_extensions.sql`
- `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/014_agno_storage.sql`
- `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/015_subscription_tier_redesign.sql`
- `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/__tests__/migrations.e2e.test.sql`
- `/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/README.md`
- `/Users/prodigy/prodigy/social-agent/infra/supabase/run-migrations.sh`

### Modified files
- `/Users/prodigy/prodigy/social-agent/app/src/lib/schema.sql` (regenerated)
- `/Users/prodigy/prodigy/social-agent/CLAUDE.md` (Tables section updated)

## Definition of done checklist

- [x] All migrations written; idempotent (IF NOT EXISTS + DO $$ exception guards)
- [x] Data migration handles existing rows (free→NULL+trial_eligible, starter→launch, pro→growth, business→scale)
- [x] RLS on every new public table (11 tables with auth.uid()=user_id policies)
- [x] pgvector extension + HNSW index + IVFFlat index created (migration 007)
- [x] E2E test written (17 assertions; plain SQL; psql-runnable)
- [x] schema.sql regenerated
- [x] CLAUDE.md Tables section updated
- [x] Log updated (this file)

## Test run note

Tests require a live Postgres instance with pgvector. Cannot auto-run without
a local Supabase stack or DATABASE_URL. Tests are structured to exit non-zero
on first failure via RAISE EXCEPTION, with PASS notices on success.

No escalations required. All work within scope.
