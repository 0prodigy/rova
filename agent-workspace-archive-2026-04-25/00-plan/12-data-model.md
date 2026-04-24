# Rova — Data Model (new + changed Supabase tables)

Status: LOCKED. All new tables added via numbered migrations in `infra/supabase/migrations/`.

Existing tables stay: `profiles`, `social_accounts`, `personas`, `posts`, `goals`, `recommendations`, `subscriptions`, `waitlist`.

## Migration files (run order)

- `005_agent_runs.sql` — `agent_runs`, `agent_steps`
- `006_agent_observations.sql` — `agent_observations`
- `007_agent_memory.sql` — `agent_memory_short`, `agent_memory_long` (pgvector)
- `008_approval_queue.sql` — `approval_queue`
- `009_usage_events.sql` — `usage_events` + `usage_monthly` materialized view
- `010_guardrail_events.sql` — `guardrail_events`
- `011_prompt_versions.sql` — `prompt_versions`
- `012_platform_adapters_state.sql` — `platform_adapter_state`
- `013_subscription_extensions.sql` — adds `billing_provider`, `stripe_customer_id`, `stripe_subscription_id`, `amount_usd`; adds `brand_voice`, `goal_params`, `auto_approve`, `preferred_currency` to `profiles`; creates `processed_webhook_events`
- `014_agno_storage.sql` — creates schema `agno_sessions` with Agno's session + memory tables (lifted from Agno's DDL; migration-locked per ADR-005)
- `015_subscription_tier_redesign.sql` — migrates `subscription_tier` enum from `{free,starter,pro,business}` to `{launch,growth,scale}`

## Enum extensions

```sql
CREATE TYPE agent_goal_type AS ENUM ('f07_linkedin_interview', 'f08_instagram_collab');
CREATE TYPE agent_run_status AS ENUM ('running','waiting_approval','paused','complete','error','cancelled');
CREATE TYPE approval_action_type AS ENUM (
  'linkedin_comment','linkedin_connect_deeplink','linkedin_dm',
  'instagram_comment','instagram_follow','instagram_dm',
  'post_publish');
CREATE TYPE approval_status AS ENUM ('pending','approved','rejected','sent','failed','expired','auto_approved');
CREATE TYPE memory_kind AS ENUM ('brand_voice','correction','lesson','outcome','preference','fact');
CREATE TYPE usage_category AS ENUM ('llm_prompt','llm_completion','tavily','firecrawl','zernio_call','embedding','meta_graph_call','scraper_call');
CREATE TYPE guardrail_category AS ENUM ('toxicity','brand_safety','rate_limit','budget','policy');
CREATE TYPE billing_provider AS ENUM ('razorpay','stripe');
```

## 005_agent_runs.sql, 006_agent_observations.sql, 007_agent_memory.sql, 008_approval_queue.sql, 009_usage_events.sql, 010_guardrail_events.sql, 011_prompt_versions.sql, 012_platform_adapters_state.sql

Unchanged from the prior spec — see the Wave 1 brief and the prior DDL. (Briefs 10 + 26 still follow the same shapes.) Key point: `agent_memory_long` retains its 768-dim pgvector column with HNSW index and `deleted_at` soft-delete — used by both our `tools/memory.py` and the `AgnoMemoryAdapter`.

## 013_subscription_extensions.sql

```sql
ALTER TABLE subscriptions ADD COLUMN billing_provider billing_provider NOT NULL DEFAULT 'razorpay';
ALTER TABLE subscriptions ADD COLUMN stripe_customer_id text;
ALTER TABLE subscriptions ADD COLUMN stripe_subscription_id text;
ALTER TABLE subscriptions ADD COLUMN amount_usd numeric(10,2);
ALTER TABLE profiles ADD COLUMN brand_voice jsonb;
ALTER TABLE profiles ADD COLUMN goal_params jsonb;
ALTER TABLE profiles ADD COLUMN auto_approve jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE profiles ADD COLUMN preferred_currency text CHECK (preferred_currency IN ('INR','USD'));

CREATE TABLE processed_webhook_events (
  provider text NOT NULL,
  event_id text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, event_id)
);
```

## 014_agno_storage.sql (Agno session + memory tables)

Decision: we migration-lock Agno's DDL rather than let `auto_upgrade_schema=True` run in production. Rationale: deterministic migrations, no schema drift, RLS policies attached at create time. CI runs `auto_upgrade_schema=True` against an empty DB and diffs DDL against this file; drift fails CI.

```sql
CREATE SCHEMA IF NOT EXISTS agno_sessions;

-- Mirrors agno.storage.postgres.PostgresStorage(mode='agent') DDL.
CREATE TABLE agno_sessions.agno_agent_sessions (
  session_id text PRIMARY KEY,
  agent_id text,
  team_session_id text,
  user_id text,
  memory jsonb,
  session_data jsonb,
  extra_data jsonb,
  created_at bigint,
  updated_at bigint
);
CREATE INDEX idx_agno_agent_sessions_user ON agno_sessions.agno_agent_sessions(user_id);

-- Team-mode sessions (separate table to avoid issue #2548 team_session_id bug).
CREATE TABLE agno_sessions.agno_team_sessions (
  session_id text PRIMARY KEY,
  team_id text,
  user_id text,
  memory jsonb,
  session_data jsonb,
  extra_data jsonb,
  created_at bigint,
  updated_at bigint
);
CREATE INDEX idx_agno_team_sessions_user ON agno_sessions.agno_team_sessions(user_id);

-- Agno memory v2 long-term user memory table (in addition to our agent_memory_long).
CREATE TABLE agno_sessions.agno_memories (
  memory_id text PRIMARY KEY,
  memory text NOT NULL,
  topics jsonb,
  input text,
  user_id text,
  agent_id text,
  team_id text,
  updated_at bigint
);
CREATE INDEX idx_agno_memories_user ON agno_sessions.agno_memories(user_id);

-- No RLS on agno_sessions.* — service-role-only; never exposed to user clients.
-- Cross-user isolation enforced by Agno always receiving explicit session_id / user_id
-- and our service never forwarding arbitrary session_id from client input.
```

Agno is instantiated with `auto_upgrade_schema=False` in production. Refs: `05-research/agno-production-patterns-2026.md` §3, https://github.com/agno-agi/agno/issues/2548.

## 015_subscription_tier_redesign.sql

Migrates the enum. Two-phase to stay zero-downtime:

```sql
-- Phase 1: create new type, map existing rows.
CREATE TYPE subscription_tier_new AS ENUM ('launch','growth','scale');

-- Staging: a trigger on subscriptions / profiles writes new_tier alongside old during a brief window.
ALTER TABLE profiles ADD COLUMN subscription_tier_new subscription_tier_new;
UPDATE profiles SET subscription_tier_new = CASE subscription_tier::text
  WHEN 'starter'  THEN 'launch'::subscription_tier_new
  WHEN 'pro'      THEN 'growth'::subscription_tier_new
  WHEN 'business' THEN 'scale' ::subscription_tier_new
  WHEN 'free'     THEN NULL
  ELSE NULL END;

ALTER TABLE subscriptions ADD COLUMN tier_new subscription_tier_new;
UPDATE subscriptions SET tier_new = CASE tier::text
  WHEN 'starter'  THEN 'launch'::subscription_tier_new
  WHEN 'pro'      THEN 'growth'::subscription_tier_new
  WHEN 'business' THEN 'scale' ::subscription_tier_new
  ELSE NULL END;

-- Phase 2 (same migration, guarded by application cutover): swap columns, drop old enum.
ALTER TABLE profiles DROP COLUMN subscription_tier;
ALTER TABLE profiles RENAME COLUMN subscription_tier_new TO subscription_tier;
ALTER TABLE subscriptions DROP COLUMN tier;
ALTER TABLE subscriptions RENAME COLUMN tier_new TO tier;
DROP TYPE subscription_tier;
ALTER TYPE subscription_tier_new RENAME TO subscription_tier;
```

**Data migration plan for existing free-tier users:** they lose `free`. At cutover:
1. Insert a row into `user_notifications` (new table — out of scope here; emit via Supabase function) with an "offer: start Launch trial" CTA.
2. Set `profiles.subscription_tier = NULL` + `profiles.trial_eligible = true`.
3. UI routes all previously-free users to a one-click trial flow on next login.
4. Grace window: 30 days read-only access to account data, all agent actions blocked.

## Retention + GDPR

- `agent_memory_short` auto-purged via pg_cron using `expires_at`.
- `agent_memory_long` soft-delete via `deleted_at`; hard-delete via Inngest 30-day cron.
- `agent_observations` + `usage_events` retained 180 days.
- `agno_sessions.*` cascade on user delete — add explicit delete in our user-deletion handler (no FK on `user_id` since Agno stores it as `text`).
- On `auth.users` delete: all domain agent tables cascade via FK; Agno tables cleared explicitly.

## RLS summary

Every new `public.*` table has RLS enabled with `auth.uid() = user_id` policy. `agno_sessions.*` has no RLS — service-role-only access, isolation enforced at the adapter boundary.
