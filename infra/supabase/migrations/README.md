# Supabase Migrations — Rova

## Run order

All migrations must be applied **in order**. Each is idempotent (`IF NOT EXISTS`, `DO $$ BEGIN ... EXCEPTION WHEN duplicate_object`).

### Legacy (in `app/src/lib/migrations/`)

| # | File | What it does |
|---|------|--------------|
| 001 | `001_add_insights_columns.sql` | Adds `insights_data`, `insights_status`, `insights_fetched_at` to `social_accounts` |
| 002 | `002_add_instagram_facebook.sql` | Extends `platform_type` enum with `instagram`, `facebook` |
| 003 | `003_subscriptions.sql` | Creates `subscriptions` table + `subscription_tier` / `subscription_status` enums |
| 004 | `004_add_zernio_api_key.sql` | Adds `zernio_api_key` column to `profiles` |

### New (in `infra/supabase/migrations/`)

| # | File | What it does |
|---|------|--------------|
| 005 | `005_agent_runs.sql` | `agent_runs`, `agent_steps` tables + `agent_goal_type`, `agent_run_status` enums |
| 006 | `006_agent_observations.sql` | `agent_observations` table (ADR-009 thought/action/outcome triples) |
| 007 | `007_agent_memory.sql` | `agent_memory_short`, `agent_memory_long` (pgvector 768-dim HNSW+IVFFlat) |
| 008 | `008_approval_queue.sql` | `approval_queue` table (HITL) + `approval_action_type`, `approval_status` enums |
| 009 | `009_usage_events.sql` | `usage_events` table + `usage_monthly` materialized view + `usage_category` enum |
| 010 | `010_guardrail_events.sql` | `guardrail_events` table + `guardrail_category` enum |
| 011 | `011_prompt_versions.sql` | `prompt_versions` table |
| 012 | `012_platform_adapters_state.sql` | `platform_adapter_state` table + social_accounts extensions + more platform_type values |
| 013 | `013_subscription_extensions.sql` | Subscription + profiles extensions (Stripe, trial, billing_region) + `processed_webhook_events` |
| 014 | `014_agno_storage.sql` | `agno_sessions` schema with Agno's session/memory tables (migration-locked, ADR-005) |
| 015 | `015_subscription_tier_redesign.sql` | Replaces `{free,starter,pro,business}` enum with `{launch,growth,scale}`; data-migrates rows |
| 016 | `016_add_razorpay_subscription_id.sql` | Adds `razorpay_subscription_id` to `subscriptions` table |
| 017 | `017_platform_waitlist.sql` | `platform_waitlist` table for coming-soon platform interest |
| 018 | `018_goals_redesign.sql` | Adds `platforms[]`, `target_value`, `target_timeframe` to `goals`; adds `get_interview_calls`, `land_brand_collabs`, `user_defined` to `goal_type` enum |

### Migration 018 SQL (create file `infra/supabase/migrations/018_goals_redesign.sql`):

```sql
-- Migration 018: Goals redesign
-- Adds platforms[], target_value, target_timeframe columns and new goal_type enum values.
-- Run after 017_platform_waitlist.sql

-- 1. Add new goal_type enum values (idempotent via IF NOT EXISTS)
ALTER TYPE goal_type ADD VALUE IF NOT EXISTS 'get_interview_calls';
ALTER TYPE goal_type ADD VALUE IF NOT EXISTS 'land_brand_collabs';
ALTER TYPE goal_type ADD VALUE IF NOT EXISTS 'user_defined';

-- 2. Add new columns to goals table
ALTER TABLE goals
  ADD COLUMN IF NOT EXISTS platforms        text[]  NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS target_value     integer,
  ADD COLUMN IF NOT EXISTS target_timeframe text;

COMMENT ON COLUMN goals.platforms IS
  'Array of platform names this goal targets (e.g. [''{linkedin}'', ''{instagram}''])';
COMMENT ON COLUMN goals.target_value IS
  'Optional numeric target (e.g. 1000 for 1000 followers)';
COMMENT ON COLUMN goals.target_timeframe IS
  'Optional human-readable timeframe (e.g. "30 days", "Q3 2026")';
```

## Quick start

```bash
# Apply all migrations (005–015) against a local Supabase dev stack:
export SUPABASE_DATABASE_URL="postgresql://postgres:postgres@localhost:54322/postgres"
./infra/supabase/run-migrations.sh --from=005

# Or apply everything from scratch (requires schema.sql first):
psql "$SUPABASE_DATABASE_URL" -f app/src/lib/schema.sql
./infra/supabase/run-migrations.sh
```

## Prerequisites

- PostgreSQL 15+ (Supabase ships 15)
- `pgvector` extension available (enabled in migration 007)
- `pg_cron` extension available on Supabase (enable in Extensions UI for scheduled purges)
- `psql` client installed locally

## Rollback

Each migration file has a `-- ROLLBACK:` comment block at the top listing the DROP statements needed to undo it. Apply them **in reverse order**. Migration 015 is not safely reversible without a data snapshot — take a `pg_dump` before running it.

## Agno DDL drift CI check

Migration 014 locks Agno's table DDL. To verify no drift has occurred:

```python
# In CI / dev:
from agno.storage.postgres import PostgresStorage
storage = PostgresStorage(
    table_name="agno_agent_sessions_ci_test",
    db_url=os.environ["CI_DB_URL"],
    schema="agno_sessions_ci",
    auto_upgrade_schema=True,
    mode="agent",
)
storage.create()
# Then diff pg_dump output against migration 014 DDL.
# Any column additions = drift = CI failure.
```

## RLS summary

| Table | RLS | Policy |
|-------|-----|--------|
| `agent_runs` | ✓ | `auth.uid() = user_id` |
| `agent_steps` | ✓ | `auth.uid() = user_id` |
| `agent_observations` | ✓ | `auth.uid() = user_id` |
| `agent_memory_short` | ✓ | `auth.uid() = user_id` |
| `agent_memory_long` | ✓ | `auth.uid() = user_id` |
| `approval_queue` | ✓ | `auth.uid() = user_id` |
| `usage_events` | ✓ | `auth.uid() = user_id` |
| `guardrail_events` | ✓ | `auth.uid() = user_id` |
| `prompt_versions` | ✓ | SELECT for all authenticated; writes via service role |
| `platform_adapter_state` | ✓ | `auth.uid() = user_id` |
| `processed_webhook_events` | ✓ (no policies) | Service role only |
| `agno_sessions.*` | None | Service role only; isolation at adapter boundary |
