-- =============================================================================
-- Rova (SocialClaw) — Merged Database Schema
-- Generated: 2026-04-18
--
-- Run order:
--   1. This file (base schema)
--   2. app/src/lib/migrations/001_add_insights_columns.sql
--   3. app/src/lib/migrations/002_add_instagram_facebook.sql
--   4. app/src/lib/migrations/003_subscriptions.sql
--   5. app/src/lib/migrations/004_add_zernio_api_key.sql  (legacy; dropped by 024)
--   6. infra/supabase/migrations/005_agent_runs.sql
--   7. infra/supabase/migrations/006_agent_observations.sql
--   8. infra/supabase/migrations/007_agent_memory.sql
--   9. infra/supabase/migrations/008_approval_queue.sql
--  10. infra/supabase/migrations/009_usage_events.sql
--  11. infra/supabase/migrations/010_guardrail_events.sql
--  12. infra/supabase/migrations/011_prompt_versions.sql
--  13. infra/supabase/migrations/012_platform_adapters_state.sql
--  14. infra/supabase/migrations/013_subscription_extensions.sql
--  15. infra/supabase/migrations/014_agno_storage.sql
--  16. infra/supabase/migrations/015_subscription_tier_redesign.sql
-- =============================================================================

-- ── Extensions ────────────────────────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS vector;

-- ── Base enum types ───────────────────────────────────────────────────────────
-- platform_type: extended to 14 platforms via migrations 002 + 012
CREATE TYPE platform_type AS ENUM (
  'bluesky', 'twitter', 'linkedin', 'threads',
  'instagram', 'facebook',
  'youtube', 'tiktok', 'pinterest', 'reddit', 'mastodon',
  'snapchat', 'whatsapp'
);

CREATE TYPE post_status AS ENUM ('draft', 'pending_approval', 'approved', 'published', 'rejected');
CREATE TYPE post_source AS ENUM ('user_draft', 'ai_generated', 'ai_improved', 'recommendation');
CREATE TYPE goal_type AS ENUM ('grow_followers', 'increase_engagement', 'build_authority', 'drive_traffic');
CREATE TYPE recommendation_status AS ENUM ('pending', 'accepted', 'dismissed');

-- Subscription types (post migration 015: {launch, growth, scale})
-- NOTE: schema.sql shows the final state after all migrations.
CREATE TYPE subscription_tier AS ENUM ('launch', 'growth', 'scale');
CREATE TYPE subscription_status AS ENUM ('active', 'cancelled', 'expired', 'pending');
CREATE TYPE billing_provider AS ENUM ('razorpay', 'stripe');

-- Agent types (migration 005+)
CREATE TYPE agent_goal_type AS ENUM ('f07_linkedin_interview', 'f08_instagram_collab');
CREATE TYPE agent_run_status AS ENUM ('running', 'waiting_approval', 'paused', 'complete', 'error', 'cancelled');
CREATE TYPE approval_action_type AS ENUM (
  'linkedin_comment', 'linkedin_connect_deeplink', 'linkedin_dm',
  'instagram_comment', 'instagram_follow', 'instagram_dm',
  'post_publish'
);
CREATE TYPE approval_status AS ENUM (
  'pending', 'approved', 'rejected', 'sent', 'failed', 'expired', 'auto_approved'
);
CREATE TYPE memory_kind AS ENUM (
  'brand_voice', 'correction', 'lesson', 'outcome', 'preference', 'fact'
);
CREATE TYPE usage_category AS ENUM (
  'llm_prompt', 'llm_completion', 'tavily', 'firecrawl',
  'llm_call', 'embedding', 'meta_graph_call', 'scraper_call'
);
CREATE TYPE guardrail_category AS ENUM (
  'toxicity', 'brand_safety', 'rate_limit', 'budget', 'policy'
);

-- ── Profiles (extends Supabase auth.users) ────────────────────────────────────
CREATE TABLE profiles (
  id                  uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE,
  display_name        text,
  avatar_url          text,
  onboarding_complete boolean NOT NULL DEFAULT false,
  -- Subscription (denormalized from subscriptions table for fast access)
  subscription_tier   subscription_tier,  -- NULL = no active subscription
  trial_eligible      boolean NOT NULL DEFAULT false,
  -- platform_api_key: T-P0 removed (dropped by migration 024)
  -- Agent configuration
  brand_voice         jsonb,
  goal_params         jsonb,
  auto_approve        jsonb NOT NULL DEFAULT '{}',
  preferred_currency  text CHECK (preferred_currency IN ('INR','USD')),
  created_at          timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN profiles.subscription_tier IS
  'Denormalized tier. NULL = no active subscription or former free-tier user '
  '(check trial_eligible). Enum: launch | growth | scale.';

-- ── Social accounts connected by users ───────────────────────────────────────
CREATE TABLE social_accounts (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  platform           platform_type NOT NULL,
  platform_username  text NOT NULL,
  access_token       text NOT NULL,
  refresh_token      text,
  token_expires_at   timestamptz,
  connected_at       timestamptz NOT NULL DEFAULT now(),
  is_active          boolean NOT NULL DEFAULT true,
  -- Insights (migration 001)
  insights_data      jsonb,
  insights_fetched_at timestamptz,
  insights_status    text DEFAULT 'pending',
  -- Adapter layer (migration 012; deprecated column dropped by migration 024)
  platform_account_id text,
  platform_user_id   text,
  provider_overrides jsonb NOT NULL DEFAULT '{}'
);

COMMENT ON COLUMN social_accounts.provider_overrides IS
  'Per-account capability→provider overrides for the adapter registry (ADR-006).';

CREATE INDEX idx_social_accounts_user ON social_accounts(user_id);

-- ── AI-generated persona ──────────────────────────────────────────────────────
CREATE TABLE personas (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  platform     text NOT NULL,
  persona_data jsonb NOT NULL DEFAULT '{}',
  posts_analyzed integer NOT NULL DEFAULT 0,
  generated_at timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_personas_user_platform ON personas(user_id, platform);

-- ── Posts ─────────────────────────────────────────────────────────────────────
CREATE TABLE posts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  platform         text NOT NULL,
  content          text NOT NULL,
  original_draft   text,
  status           post_status NOT NULL DEFAULT 'draft',
  source           post_source NOT NULL,
  platform_post_id text,
  published_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_posts_user        ON posts(user_id);
CREATE INDEX idx_posts_user_status ON posts(user_id, status);

-- ── Goals ─────────────────────────────────────────────────────────────────────
CREATE TABLE goals (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  goal_type          goal_type NOT NULL,
  target_description text NOT NULL,
  is_active          boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_goals_user ON goals(user_id);

-- ── Recommendations ───────────────────────────────────────────────────────────
CREATE TABLE recommendations (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id   uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  platform  text NOT NULL,
  content   text NOT NULL,
  reasoning text NOT NULL,
  goal_id   uuid REFERENCES goals(id) ON DELETE SET NULL,
  status    recommendation_status NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_recommendations_user        ON recommendations(user_id);
CREATE INDEX idx_recommendations_user_status ON recommendations(user_id, status);

-- ── Subscriptions ─────────────────────────────────────────────────────────────
CREATE TABLE subscriptions (
  id                    uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id               uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  tier                  subscription_tier,  -- NULL for former free-tier / no-plan users
  billing_provider      billing_provider NOT NULL DEFAULT 'razorpay',
  -- Razorpay fields
  razorpay_order_id     text,
  razorpay_payment_id   text,
  razorpay_signature    text,
  amount                integer NOT NULL DEFAULT 0,
  currency              text NOT NULL DEFAULT 'INR',
  -- Stripe fields
  stripe_customer_id    text,
  stripe_subscription_id text,
  amount_usd            numeric(10,2),
  billing_region        text,
  -- Status + lifecycle
  status                subscription_status NOT NULL DEFAULT 'active',
  billing_cycle         text CHECK (billing_cycle IN ('monthly','yearly')),
  trial_eligible        boolean NOT NULL DEFAULT false,
  trial_ends_at         timestamptz,
  current_period_start  timestamptz DEFAULT now(),
  current_period_end    timestamptz,
  created_at            timestamptz DEFAULT now(),
  updated_at            timestamptz DEFAULT now()
);

CREATE INDEX idx_subscriptions_user_id          ON subscriptions(user_id);
CREATE INDEX idx_subscriptions_status           ON subscriptions(status);
CREATE INDEX idx_subscriptions_stripe_customer  ON subscriptions(stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;
CREATE INDEX idx_subscriptions_billing_provider ON subscriptions(billing_provider);

-- ── Waitlist ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS waitlist (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email      text UNIQUE NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ── Agent runs ────────────────────────────────────────────────────────────────
CREATE TABLE agent_runs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  goal_id           uuid REFERENCES goals(id) ON DELETE SET NULL,
  goal_type         agent_goal_type NOT NULL,
  status            agent_run_status NOT NULL DEFAULT 'running',
  agno_session_id   text UNIQUE,
  inngest_run_id    text,
  langfuse_trace_id text,
  otel_trace_id     text,
  state             jsonb NOT NULL DEFAULT '{}',
  tick              integer NOT NULL DEFAULT 0,
  total_cost_usd    numeric(10,4) NOT NULL DEFAULT 0,
  total_tokens      integer NOT NULL DEFAULT 0,
  started_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  finished_at       timestamptz,
  error_message     text,
  CONSTRAINT agent_runs_tick_non_negative CHECK (tick >= 0)
);

CREATE INDEX idx_agent_runs_user         ON agent_runs(user_id);
CREATE INDEX idx_agent_runs_status       ON agent_runs(status);
CREATE INDEX idx_agent_runs_goal_type    ON agent_runs(goal_type);
CREATE INDEX idx_agent_runs_updated_at   ON agent_runs(updated_at DESC);
CREATE INDEX idx_agent_runs_agno_session ON agent_runs(agno_session_id);

-- ── Agent steps ───────────────────────────────────────────────────────────────
CREATE TABLE agent_steps (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id          uuid NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES profiles(id)   ON DELETE CASCADE,
  tick            integer NOT NULL,
  node_id         text NOT NULL,
  agent_name      text,
  inngest_step_id text,
  input           jsonb,
  output          jsonb,
  outcome         text NOT NULL DEFAULT 'ok' CHECK (outcome IN ('ok','error','skipped')),
  cost_usd        numeric(10,4) NOT NULL DEFAULT 0,
  tokens          integer NOT NULL DEFAULT 0,
  duration_ms     integer,
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  error_text      text,
  CONSTRAINT agent_steps_tick_non_negative   CHECK (tick >= 0),
  CONSTRAINT agent_steps_unique_run_tick     UNIQUE (run_id, tick)
);

CREATE INDEX idx_agent_steps_run_id  ON agent_steps(run_id);
CREATE INDEX idx_agent_steps_user_id ON agent_steps(user_id);
CREATE INDEX idx_agent_steps_node_id ON agent_steps(node_id);

-- ── Agent observations (ADR-009) ──────────────────────────────────────────────
CREATE TABLE agent_observations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id            uuid NOT NULL REFERENCES agent_runs(id)  ON DELETE CASCADE,
  step_id           uuid          REFERENCES agent_steps(id) ON DELETE SET NULL,
  user_id           uuid NOT NULL REFERENCES profiles(id)    ON DELETE CASCADE,
  tick              integer NOT NULL,
  node_id           text NOT NULL,
  thought           text NOT NULL CHECK (char_length(thought) <= 200),
  action            jsonb NOT NULL DEFAULT '{}',
  outcome           jsonb NOT NULL DEFAULT '{}',
  otel_trace_id     text,
  langfuse_trace_id text,
  cost_usd          numeric(10,4) NOT NULL DEFAULT 0,
  tokens            integer NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agent_observations_tick_non_negative CHECK (tick >= 0)
);

CREATE INDEX idx_agent_obs_thought_fts ON agent_observations USING GIN (to_tsvector('english', thought));
CREATE INDEX idx_agent_obs_run_id      ON agent_observations(run_id);
CREATE INDEX idx_agent_obs_user_id     ON agent_observations(user_id);
CREATE INDEX idx_agent_obs_tick        ON agent_observations(run_id, tick);
CREATE INDEX idx_agent_obs_node_id     ON agent_observations(node_id);
CREATE INDEX idx_agent_obs_created     ON agent_observations(created_at DESC);

-- ── Agent memory (short-term) ─────────────────────────────────────────────────
CREATE TABLE agent_memory_short (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES profiles(id)    ON DELETE CASCADE,
  run_id     uuid          REFERENCES agent_runs(id)  ON DELETE CASCADE,
  key        text NOT NULL,
  value      jsonb NOT NULL DEFAULT '{}',
  expires_at timestamptz NOT NULL DEFAULT (now() + INTERVAL '24 hours'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_mem_short_user_run   ON agent_memory_short(user_id, run_id);
CREATE INDEX idx_mem_short_expires_at ON agent_memory_short(expires_at);

-- ── Agent memory (long-term, pgvector) ────────────────────────────────────────
CREATE TABLE agent_memory_long (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES profiles(id)    ON DELETE CASCADE,
  kind          memory_kind NOT NULL,
  content       text NOT NULL,
  embedding     vector(768),
  meta          jsonb NOT NULL DEFAULT '{}',
  source_run_id uuid REFERENCES agent_runs(id) ON DELETE SET NULL,
  deleted_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_mem_long_hnsw     ON agent_memory_long USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);
CREATE INDEX idx_mem_long_ivfflat  ON agent_memory_long USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
CREATE INDEX idx_mem_long_user_kind ON agent_memory_long(user_id, kind);
CREATE INDEX idx_mem_long_deleted   ON agent_memory_long(user_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_mem_long_source_run ON agent_memory_long(source_run_id);

-- ── Approval queue (HITL) ─────────────────────────────────────────────────────
CREATE TABLE approval_queue (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES profiles(id)    ON DELETE CASCADE,
  run_id          uuid NOT NULL REFERENCES agent_runs(id)  ON DELETE CASCADE,
  step_id         uuid          REFERENCES agent_steps(id) ON DELETE SET NULL,
  action_type     approval_action_type NOT NULL,
  status          approval_status NOT NULL DEFAULT 'pending',
  draft_content   text NOT NULL,
  platform        text NOT NULL,
  target_handle   text,
  target_url      text,
  reasoning       text,
  action_payload  jsonb NOT NULL DEFAULT '{}',
  idempotency_key text UNIQUE,
  platform_result jsonb,
  expires_at      timestamptz NOT NULL DEFAULT (now() + INTERVAL '7 days'),
  created_at      timestamptz NOT NULL DEFAULT now(),
  reviewed_at     timestamptz,
  reviewer_note   text
);

CREATE INDEX idx_approval_user_status ON approval_queue(user_id, status);
CREATE INDEX idx_approval_run_id      ON approval_queue(run_id);
CREATE INDEX idx_approval_expires_at  ON approval_queue(expires_at) WHERE status = 'pending';
CREATE INDEX idx_approval_created_at  ON approval_queue(created_at DESC);

-- ── Usage events ──────────────────────────────────────────────────────────────
CREATE TABLE usage_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES profiles(id)   ON DELETE CASCADE,
  run_id      uuid          REFERENCES agent_runs(id) ON DELETE SET NULL,
  category    usage_category NOT NULL,
  model       text,
  units       integer NOT NULL DEFAULT 0,
  cost_usd    numeric(10,6) NOT NULL DEFAULT 0,
  meta        jsonb NOT NULL DEFAULT '{}',
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_usage_events_user_id  ON usage_events(user_id);
CREATE INDEX idx_usage_events_run_id   ON usage_events(run_id);
CREATE INDEX idx_usage_events_category ON usage_events(category);
CREATE INDEX idx_usage_events_occurred ON usage_events(occurred_at DESC);
CREATE INDEX idx_usage_events_month    ON usage_events(user_id, date_trunc('month', occurred_at));

-- ── Usage monthly (materialized view) ────────────────────────────────────────
CREATE MATERIALIZED VIEW usage_monthly AS
SELECT
  user_id,
  date_trunc('month', occurred_at)::date AS month,
  category,
  count(*)       AS event_count,
  sum(units)     AS total_units,
  sum(cost_usd)  AS total_cost_usd
FROM usage_events
GROUP BY 1, 2, 3;

CREATE UNIQUE INDEX idx_usage_monthly_pk ON usage_monthly(user_id, month, category);

-- ── Guardrail events ──────────────────────────────────────────────────────────
CREATE TABLE guardrail_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES profiles(id)       ON DELETE CASCADE,
  run_id        uuid          REFERENCES agent_runs(id)     ON DELETE SET NULL,
  step_id       uuid          REFERENCES agent_steps(id)    ON DELETE SET NULL,
  queue_item_id uuid          REFERENCES approval_queue(id) ON DELETE SET NULL,
  category      guardrail_category NOT NULL,
  severity      text NOT NULL DEFAULT 'block' CHECK (severity IN ('pass','warn','block')),
  tool_name     text,
  platform      text,
  input_snippet text CHECK (char_length(input_snippet) <= 2000),
  score         numeric(6,4),
  threshold     numeric(6,4),
  detail        jsonb NOT NULL DEFAULT '{}',
  blocked       boolean NOT NULL DEFAULT true,
  occurred_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_guardrail_user_id  ON guardrail_events(user_id);
CREATE INDEX idx_guardrail_run_id   ON guardrail_events(run_id);
CREATE INDEX idx_guardrail_category ON guardrail_events(category);
CREATE INDEX idx_guardrail_severity ON guardrail_events(severity) WHERE severity IN ('warn','block');
CREATE INDEX idx_guardrail_occurred ON guardrail_events(occurred_at DESC);

-- ── Prompt versions ───────────────────────────────────────────────────────────
CREATE TABLE prompt_versions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prompt_name  text NOT NULL,
  version      integer NOT NULL,
  content      text NOT NULL,
  langfuse_id  text,
  variables    jsonb NOT NULL DEFAULT '[]',
  model_hint   text,
  temperature  numeric(3,2),
  published_by text,
  is_active    boolean NOT NULL DEFAULT false,
  notes        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT prompt_versions_unique UNIQUE (prompt_name, version)
);

CREATE INDEX idx_prompt_versions_name_active ON prompt_versions(prompt_name, is_active);
CREATE INDEX idx_prompt_versions_langfuse    ON prompt_versions(langfuse_id) WHERE langfuse_id IS NOT NULL;

-- ── Platform adapter state ────────────────────────────────────────────────────
CREATE TABLE platform_adapter_state (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  platform              platform_type NOT NULL,
  provider              text NOT NULL,
  capability            text NOT NULL,
  health                text NOT NULL DEFAULT 'healthy' CHECK (health IN ('healthy','degraded','unavailable')),
  rate_limit_remaining  integer,
  rate_limit_reset_at   timestamptz,
  calls_today           integer NOT NULL DEFAULT 0,
  calls_month           integer NOT NULL DEFAULT 0,
  last_called_at        timestamptz,
  last_error            text,
  extra                 jsonb NOT NULL DEFAULT '{}',
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_adapter_state_unique UNIQUE (user_id, platform, provider, capability)
);

CREATE INDEX idx_adapter_state_user_platform ON platform_adapter_state(user_id, platform);
CREATE INDEX idx_adapter_state_health        ON platform_adapter_state(health) WHERE health != 'healthy';

-- ── Webhook idempotency ───────────────────────────────────────────────────────
CREATE TABLE processed_webhook_events (
  provider      text NOT NULL,
  event_id      text NOT NULL,
  processed_at  timestamptz NOT NULL DEFAULT now(),
  event_type    text,
  payload_hash  text,
  PRIMARY KEY (provider, event_id)
);

CREATE INDEX idx_webhook_events_processed_at ON processed_webhook_events(processed_at DESC);

-- ── Agno session tables (schema: agno_sessions) ───────────────────────────────
CREATE SCHEMA IF NOT EXISTS agno_sessions;

CREATE TABLE agno_sessions.agno_agent_sessions (
  session_id      text PRIMARY KEY,
  agent_id        text,
  team_session_id text,
  user_id         text,
  memory          jsonb,
  session_data    jsonb,
  extra_data      jsonb,
  created_at      bigint,
  updated_at      bigint
);
CREATE INDEX idx_agno_agent_sessions_user ON agno_sessions.agno_agent_sessions(user_id);
CREATE INDEX idx_agno_agent_sessions_team ON agno_sessions.agno_agent_sessions(team_session_id) WHERE team_session_id IS NOT NULL;

CREATE TABLE agno_sessions.agno_team_sessions (
  session_id   text PRIMARY KEY,
  team_id      text,
  user_id      text,
  memory       jsonb,
  session_data jsonb,
  extra_data   jsonb,
  created_at   bigint,
  updated_at   bigint
);
CREATE INDEX idx_agno_team_sessions_user ON agno_sessions.agno_team_sessions(user_id);
CREATE INDEX idx_agno_team_sessions_team ON agno_sessions.agno_team_sessions(team_id);

CREATE TABLE agno_sessions.agno_memories (
  memory_id  text PRIMARY KEY,
  memory     text NOT NULL,
  topics     jsonb,
  input      text,
  user_id    text,
  agent_id   text,
  team_id    text,
  updated_at bigint
);
CREATE INDEX idx_agno_memories_user  ON agno_sessions.agno_memories(user_id);
CREATE INDEX idx_agno_memories_agent ON agno_sessions.agno_memories(agent_id);

-- ── Row Level Security ────────────────────────────────────────────────────────
ALTER TABLE profiles               ENABLE ROW LEVEL SECURITY;
ALTER TABLE social_accounts        ENABLE ROW LEVEL SECURITY;
ALTER TABLE personas               ENABLE ROW LEVEL SECURITY;
ALTER TABLE posts                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE goals                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE recommendations        ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions          ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_runs             ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_steps            ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_observations     ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_memory_short     ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_memory_long      ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_queue         ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_events           ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardrail_events       ENABLE ROW LEVEL SECURITY;
ALTER TABLE prompt_versions        ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_adapter_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE processed_webhook_events ENABLE ROW LEVEL SECURITY;

-- RLS policies
CREATE POLICY "Users can view own profile"   ON profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users can update own profile" ON profiles FOR UPDATE USING (auth.uid() = id);

CREATE POLICY "Users can manage own accounts"         ON social_accounts    FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users can manage own personas"         ON personas           FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users can manage own posts"            ON posts              FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users can manage own goals"            ON goals              FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Users can manage own recommendations"  ON recommendations    FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "Users can view own subscriptions"   ON subscriptions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own subscriptions" ON subscriptions FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own subscriptions" ON subscriptions FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "agent_runs_user_isolation"          ON agent_runs             FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "agent_steps_user_isolation"         ON agent_steps            FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "agent_observations_user_isolation"  ON agent_observations     FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "agent_memory_short_user_isolation"  ON agent_memory_short     FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "agent_memory_long_user_isolation"   ON agent_memory_long      FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "approval_queue_user_isolation"      ON approval_queue         FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "usage_events_user_isolation"        ON usage_events           FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "guardrail_events_user_isolation"    ON guardrail_events       FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "platform_adapter_state_user_isolation" ON platform_adapter_state FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- prompt_versions: read-only for authenticated users
CREATE POLICY "prompt_versions_read_all_authenticated"
  ON prompt_versions FOR SELECT USING (auth.role() = 'authenticated');

-- processed_webhook_events: no policies (service-role-only)
-- agno_sessions.*: no RLS (service-role-only; isolation at adapter layer)
