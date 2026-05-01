-- =============================================================================
-- Migration 001 — consolidated baseline (post-pivot, 2026-05-01)
-- =============================================================================
-- This file replaces all 41 prior migrations. It captures the canonical schema
-- the product is shipping on going forward.
--
-- Bake-ins from agent-workspace/00-plan/50-platform-design.md §4.2 + §4.3:
--   * agent_run_status enum is the canonical post-pivot set
--     (queued, intake, planning, running, awaiting_tool, awaiting_human,
--      blocked, paused, done, failed, cancelled — 11 values).
--     `intake` retained because rova-agent/src/rova_agent/agents/state.py
--     and graph.py still emit it.
--   * agent_runs.* gets the visibility columns the new UI reads
--     (last_heartbeat_at, current_node, current_step, current_thought,
--      next_action_eta, wait_reason, wait_ref, blocked_reason, tick_count,
--      last_error, paused_at, resumed_at) plus the ADR-028 / ADR-031 columns
--     already present from migration 023 (current_node_id, goal_metric,
--     prereq_spec, etc.) which the runtime writes today.
--   * Index on (status, last_heartbeat_at DESC) for stale-runs dashboards.
--
-- File layout (top to bottom):
--   1. Extensions
--   2. Schemas (langgraph, agno_sessions)
--   3. Enum types
--   4. Tables  (FK order: profiles → goals → agent_runs → dependents)
--   5. Indexes
--   6. Functions + triggers
--   7. RLS (ENABLE + policies)
--   8. Grants
--   9. Seed data
-- =============================================================================

-- ============================================================================
-- 1. Extensions
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS vector;

-- ============================================================================
-- 2. Schemas
-- ============================================================================

-- LangGraph Postgres checkpointer (ADR-020) lives in its own schema.
CREATE SCHEMA IF NOT EXISTS langgraph;

-- Agno session storage (legacy, kept for memory adapter compat — flagged in
-- handoff for a Wave-2 cleanup once AgnoMemoryAdapter is removed).
CREATE SCHEMA IF NOT EXISTS agno_sessions;

-- ============================================================================
-- 3. Enum types
-- ============================================================================

-- ── agent_run_status: §4.2 canonical 11-value set ───────────────────────────
DO $$ BEGIN
  CREATE TYPE agent_run_status AS ENUM (
    'queued',
    'intake',
    'planning',
    'running',
    'awaiting_tool',
    'awaiting_human',
    'blocked',
    'paused',
    'done',
    'failed',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── agent_wait_reason: §4.3 typed wait_reason ───────────────────────────────
DO $$ BEGIN
  CREATE TYPE agent_wait_reason AS ENUM (
    'none',
    'intake',
    'prereq_fix',
    'approval',
    'replan_confirm'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── agent_goal_type: legacy + post-pivot taxonomy ───────────────────────────
-- Kept because rova-agent writes via the literal enum value 'user_defined'
-- (see routes/goals.py:start_goal). The pre-pivot F-07/F-08 values are
-- retained as enum members for backward compat on any historical rows;
-- writers no longer emit them.
DO $$ BEGIN
  CREATE TYPE agent_goal_type AS ENUM (
    'f07_linkedin_interview',
    'f08_instagram_collab',
    'grow_followers',
    'increase_engagement',
    'build_authority',
    'drive_traffic',
    'generate_leads',
    'brand_awareness',
    'get_interviews',
    'land_collabs',
    'user_defined'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── approval_action_type ────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE approval_action_type AS ENUM (
    'linkedin_comment',
    'linkedin_connect_deeplink',
    'linkedin_dm',
    'instagram_comment',
    'instagram_follow',
    'instagram_dm',
    'post_publish',
    'copy_paste_card'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── approval_status ─────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE approval_status AS ENUM (
    'pending',
    'approved',
    'rejected',
    'sent',
    'failed',
    'expired',
    'auto_approved'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── agent_question_status ───────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE agent_question_status AS ENUM (
    'pending',
    'answered',
    'skipped',
    'expired',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── memory_kind (ADR-026, used by tools/memory/write.py via ::memory_kind) ──
DO $$ BEGIN
  CREATE TYPE memory_kind AS ENUM (
    'brand_voice',
    'correction',
    'lesson',
    'outcome',
    'preference',
    'fact'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── usage_category ──────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE usage_category AS ENUM (
    'llm_prompt',
    'llm_completion',
    'tavily',
    'firecrawl',
    'zernio_call',
    'embedding',
    'meta_graph_call',
    'scraper_call',
    'media_generation'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── guardrail_category ──────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE guardrail_category AS ENUM (
    'toxicity',
    'brand_safety',
    'rate_limit',
    'budget',
    'policy'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── media_kind / media_status ──────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE media_kind AS ENUM ('image', 'gif', 'video');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE media_status AS ENUM (
    'pending',
    'generating',
    'ready',
    'failed',
    'deleted'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── skill_status / skill_scope (ADR-027) ───────────────────────────────────
DO $$ BEGIN
  CREATE TYPE skill_status AS ENUM (
    'generated',
    'pending_review',
    'promoted',
    'archived'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE skill_scope AS ENUM ('user', 'shared');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── jobright product enums (career) ─────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE user_resume_source AS ENUM ('upload', 'paste', 'generated');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE application_status AS ENUM (
    'saved', 'applied', 'interview', 'offer', 'rejected', 'withdrawn'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE networking_source AS ENUM ('linkedin', 'alumni', 'manual');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── creator product enums ───────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE creator_post_status AS ENUM (
    'draft', 'scheduled', 'posted', 'failed', 'archived'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE brand_collab_status AS ENUM (
    'drafted', 'sent', 'responded', 'negotiating', 'closed_won', 'closed_lost'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================================
-- 4. Tables
-- ============================================================================

-- ── profiles ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.profiles (
  id            uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email         text UNIQUE,
  full_name     text,
  avatar_url    text,
  -- Brand voice + agent params (carried over from migration 013)
  brand_voice   jsonb,
  goal_params   jsonb,
  auto_approve  jsonb NOT NULL DEFAULT '{}',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.profiles IS
  'User profile data linked to auth.users. Created via auth trigger or manual insert.';

-- ── goals ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.goals (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title               text NOT NULL,
  description         text,
  status              text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'complete', 'failed', 'cancelled')),
  -- Mid-run user instructions agent consumes each tick (migration 019)
  directives_pending  text[] NOT NULL DEFAULT '{}',
  status_summary      text NOT NULL DEFAULT '',
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  completed_at        timestamptz
);

COMMENT ON TABLE public.goals IS
  'User-defined goals that drive agent execution. One or more agent_runs can execute per goal.';

-- ── agent_runs ──────────────────────────────────────────────────────────────
-- Canonical post-pivot table. The §4.2 + §4.3 visibility columns are
-- baked in here. Note: the legacy `agent_steps` table is kept (Python
-- idempotency layer at workflows/idempotency.py writes through it).
CREATE TABLE IF NOT EXISTS public.agent_runs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  goal_id           uuid REFERENCES public.goals(id) ON DELETE SET NULL,
  -- Goal taxonomy. `goal_type` is the typed enum; `goal` is a free-text alias
  -- that routes/goals.py writes for arbitrary user-defined goals.
  goal_type         agent_goal_type NOT NULL DEFAULT 'user_defined',
  goal              text,
  -- Lifecycle state (canonical 11-value set per §4.2)
  status            agent_run_status NOT NULL DEFAULT 'queued',
  -- ── Visibility surface (§4.3) ───────────────────────────────────────────
  current_node      text,
  current_step      text,
  current_thought   text,
  current_node_id   text,                         -- legacy alias, runtime writer
  last_heartbeat_at timestamptz,
  next_action_eta   timestamptz,
  wait_reason       agent_wait_reason NOT NULL DEFAULT 'none',
  wait_ref          text,                         -- text not uuid: writers also use ids like approval ids
  blocked_reason    text,
  tick_count        integer NOT NULL DEFAULT 0,
  last_error        text,
  paused_at         timestamptz,
  resumed_at        timestamptz,
  -- ── ADR-028 + ADR-031 durable state (migration 023) ─────────────────────
  next_tick_at      timestamptz,
  goal_metric       jsonb NOT NULL DEFAULT '{}',
  prereq_spec       jsonb NOT NULL DEFAULT '{}',
  -- ── Generic engine v2 columns (migration 026) ───────────────────────────
  product_surface   text,  -- pre-pivot CHECK ({career,social,generic}) dropped Slice 1c; product slugs are open-ended per pivot
  plan              jsonb NOT NULL DEFAULT '{}',
  thread_id         text,
  -- ── Frozen intake payload (migration 032) ───────────────────────────────
  params            jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- ── Live state blob authored by graph nodes ─────────────────────────────
  state             jsonb NOT NULL DEFAULT '{}',
  state_json        text,
  status_summary    text NOT NULL DEFAULT '',
  platform          text,
  -- ── Tick + cost accounting ──────────────────────────────────────────────
  -- `tick` is the legacy in-memory tick counter; `tick_count` is the §4.3
  -- column. Both kept; writers reach for whichever they were built against.
  tick              integer NOT NULL DEFAULT 0,
  total_cost_usd    numeric(10,4) NOT NULL DEFAULT 0,
  total_tokens      integer NOT NULL DEFAULT 0,
  -- ── Observability correlation ids ───────────────────────────────────────
  agno_session_id   text UNIQUE,
  inngest_run_id    text,
  langfuse_trace_id text,
  otel_trace_id     text,
  -- ── Timestamps ──────────────────────────────────────────────────────────
  started_at        timestamptz NOT NULL DEFAULT now(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  finished_at       timestamptz,
  error_message     text,
  CONSTRAINT agent_runs_tick_non_negative      CHECK (tick >= 0),
  CONSTRAINT agent_runs_tick_count_non_negative CHECK (tick_count >= 0)
);

COMMENT ON TABLE public.agent_runs IS
  'One row per durable agent execution. §4.2 enum + §4.3 visibility surface. '
  'thread_id = LangGraph checkpointer key; agno_session_id retained for the '
  'AgnoMemoryAdapter compat path.';

-- ── agent_steps ─────────────────────────────────────────────────────────────
-- Live: workflows/idempotency.py writes through (step_name, status,
-- idempotency_key, input_json, output_json, completed_at, error_message).
-- The compat trigger fills (node_id, user_id, tick, outcome, started_at)
-- so the original NOT-NULL contract holds.
CREATE TABLE IF NOT EXISTS public.agent_steps (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id            uuid NOT NULL REFERENCES public.agent_runs(id) ON DELETE CASCADE,
  user_id           uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  tick              integer NOT NULL,
  node_id           text NOT NULL,
  agent_name        text,
  inngest_step_id   text,
  input             jsonb,
  output            jsonb,
  outcome           text NOT NULL DEFAULT 'ok'
    CHECK (outcome IN ('ok', 'error', 'skipped')),
  cost_usd          numeric(10,4) NOT NULL DEFAULT 0,
  tokens            integer NOT NULL DEFAULT 0,
  duration_ms       integer,
  -- Compat columns the Python idempotency layer writes through
  step_name         text,
  status            text CHECK (status IN ('started','complete','failed','intent')),
  idempotency_key   text,
  input_json        text,
  output_json       text,
  error_message     text,
  started_at        timestamptz NOT NULL DEFAULT now(),
  completed_at      timestamptz,
  finished_at       timestamptz,
  error_text        text,
  CONSTRAINT agent_steps_tick_non_negative CHECK (tick >= 0),
  CONSTRAINT agent_steps_unique_run_tick UNIQUE (run_id, tick)
);

COMMENT ON TABLE public.agent_steps IS
  'Fine-grained step log within a run. Python idempotency layer writes the '
  'compat columns (step_name/status/idempotency_key); BEFORE-INSERT trigger '
  'fills the canonical NOT-NULL columns.';

-- ── agent_observations ─────────────────────────────────────────────────────
-- Live: workflows/idempotency.write_observation() writes
-- (run_id, stage, kind, idempotency_key, content_json, output_json, observed_at).
-- The compat trigger fills the NOT-NULL canonical columns.
CREATE TABLE IF NOT EXISTS public.agent_observations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id            uuid NOT NULL REFERENCES public.agent_runs(id)  ON DELETE CASCADE,
  step_id           uuid          REFERENCES public.agent_steps(id) ON DELETE SET NULL,
  user_id           uuid NOT NULL REFERENCES public.profiles(id)    ON DELETE CASCADE,
  tick              integer NOT NULL,
  node_id           text NOT NULL,
  thought           text NOT NULL CHECK (char_length(thought) <= 200),
  action            jsonb NOT NULL DEFAULT '{}',
  outcome           jsonb NOT NULL DEFAULT '{}',
  otel_trace_id     text,
  langfuse_trace_id text,
  cost_usd          numeric(10,4) NOT NULL DEFAULT 0,
  tokens            integer NOT NULL DEFAULT 0,
  -- Compat columns (Python writers use these directly)
  stage             text,
  kind              text,
  idempotency_key   text,
  content_json      text,
  output_json       text,
  observed_at       timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agent_observations_tick_non_negative CHECK (tick >= 0)
);

COMMENT ON TABLE public.agent_observations IS
  'ADR-009 thought/action/outcome triples. Python writes via the flat compat '
  'columns (stage/kind/content_json); BEFORE-INSERT trigger maps them to the '
  'canonical NOT-NULL columns.';

-- ── agent_memory_short ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.agent_memory_short (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  run_id     uuid          REFERENCES public.agent_runs(id) ON DELETE CASCADE,
  key        text NOT NULL,
  value      jsonb NOT NULL DEFAULT '{}',
  expires_at timestamptz NOT NULL DEFAULT (now() + INTERVAL '24 hours'),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ── agent_memory_long (pgvector 768-dim, Gemini embedding-001) ─────────────
CREATE TABLE IF NOT EXISTS public.agent_memory_long (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind          memory_kind NOT NULL,
  content       text NOT NULL,
  embedding     vector(768),
  meta          jsonb NOT NULL DEFAULT '{}',
  source_run_id uuid REFERENCES public.agent_runs(id) ON DELETE SET NULL,
  deleted_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- ── approval_queue ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.approval_queue (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              uuid NOT NULL REFERENCES public.profiles(id)    ON DELETE CASCADE,
  -- Nullable: compose-page manual drafts have no agent run (migration 020).
  run_id               uuid          REFERENCES public.agent_runs(id)  ON DELETE CASCADE,
  step_id              uuid          REFERENCES public.agent_steps(id) ON DELETE SET NULL,
  action_type          approval_action_type NOT NULL,
  status               approval_status NOT NULL DEFAULT 'pending',
  draft_content        text NOT NULL,
  platform             text NOT NULL,
  target_handle        text,
  target_url           text,
  reasoning            text,
  action_payload       jsonb NOT NULL DEFAULT '{}',
  idempotency_key      text UNIQUE,
  platform_result      jsonb,
  -- Generic engine v2 wiring (migration 019)
  action_id            text UNIQUE,
  content              text,
  predicted_impact     numeric(4,3) DEFAULT 0.5,
  decided_at           timestamptz,
  decided_by           text,
  rejection_reason     text,
  -- Copy-paste card (Wave C6, migrations 030/030b)
  card_title           text,
  destination_url_card text,
  instructions_card    text,
  confirm_action_card  text,
  expires_at           timestamptz NOT NULL DEFAULT (now() + INTERVAL '7 days'),
  created_at           timestamptz NOT NULL DEFAULT now(),
  reviewed_at          timestamptz,
  reviewer_note        text,
  CONSTRAINT approval_queue_card_body_len CHECK (
    action_type <> 'copy_paste_card'
    OR (length(draft_content) BETWEEN 50 AND 4000)
  ),
  CONSTRAINT approval_queue_card_instructions_len CHECK (
    action_type <> 'copy_paste_card'
    OR (instructions_card IS NULL OR length(instructions_card) <= 500)
  ),
  CONSTRAINT approval_queue_card_confirm_values CHECK (
    confirm_action_card IS NULL
    OR confirm_action_card IN ('i_did_it', 'skip', 'reject')
  )
);

COMMENT ON TABLE public.approval_queue IS
  'Human-in-the-loop queue. action_type=copy_paste_card surfaces ADR-031 '
  'copy-content fallback cards; other action_types are platform-bound drafts.';

-- ── agent_questions (Action Center INBOUND queue) ──────────────────────────
CREATE TABLE IF NOT EXISTS public.agent_questions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES public.profiles(id)     ON DELETE CASCADE,
  run_id          uuid NOT NULL REFERENCES public.agent_runs(id)   ON DELETE CASCADE,
  step_id         uuid          REFERENCES public.agent_steps(id)  ON DELETE SET NULL,
  question_text   text NOT NULL CHECK (char_length(question_text) <= 500),
  reasoning       text,
  options         jsonb NOT NULL DEFAULT '[]'::jsonb,
  answer_value    text,
  answer_note     text,
  status          agent_question_status NOT NULL DEFAULT 'pending',
  idempotency_key text UNIQUE,
  expires_at      timestamptz NOT NULL DEFAULT (now() + INTERVAL '24 hours'),
  created_at      timestamptz NOT NULL DEFAULT now(),
  answered_at     timestamptz,
  context         jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- ── usage_events ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.usage_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  run_id       uuid          REFERENCES public.agent_runs(id) ON DELETE SET NULL,
  category     usage_category NOT NULL,
  model        text,
  units        integer NOT NULL DEFAULT 0,
  cost_usd     numeric(10,6) NOT NULL DEFAULT 0,
  meta         jsonb NOT NULL DEFAULT '{}',
  occurred_at  timestamptz NOT NULL DEFAULT now()
);

-- ── guardrail_events ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.guardrail_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES public.profiles(id)    ON DELETE CASCADE,
  run_id        uuid          REFERENCES public.agent_runs(id)  ON DELETE SET NULL,
  step_id       uuid          REFERENCES public.agent_steps(id) ON DELETE SET NULL,
  queue_item_id uuid          REFERENCES public.approval_queue(id) ON DELETE SET NULL,
  category      guardrail_category NOT NULL,
  severity      text NOT NULL DEFAULT 'block'
    CHECK (severity IN ('pass', 'warn', 'block')),
  tool_name     text,
  platform      text,
  input_snippet text CHECK (char_length(input_snippet) <= 2000),
  score         numeric(6,4),
  threshold     numeric(6,4),
  detail        jsonb NOT NULL DEFAULT '{}',
  blocked       boolean NOT NULL DEFAULT true,
  occurred_at   timestamptz NOT NULL DEFAULT now()
);

-- ── media_assets (on-demand image/gif/video generation) ────────────────────
CREATE TABLE IF NOT EXISTS public.media_assets (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid NOT NULL REFERENCES public.profiles(id)       ON DELETE CASCADE,
  run_id                uuid          REFERENCES public.agent_runs(id)     ON DELETE SET NULL,
  approval_id           uuid          REFERENCES public.approval_queue(id) ON DELETE SET NULL,
  kind                  media_kind   NOT NULL,
  status                media_status NOT NULL DEFAULT 'pending',
  prompt                text NOT NULL CHECK (char_length(prompt) <= 2000),
  negative_prompt       text,
  model                 text NOT NULL,
  vendor                text NOT NULL DEFAULT 'fal.ai',
  storage_path          text,
  signed_url            text,
  signed_url_expires_at timestamptz,
  width                 integer,
  height                integer,
  duration_ms           integer,
  cost_usd              numeric(10,6) NOT NULL DEFAULT 0,
  fal_request_id        text,
  error_message         text,
  metadata              jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  completed_at          timestamptz
);

-- ── tool_registry ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tool_registry (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                 text UNIQUE NOT NULL,
  version              text NOT NULL,
  category             text NOT NULL,
  description          text NOT NULL,
  input_schema         jsonb NOT NULL DEFAULT '{}',
  output_schema        jsonb NOT NULL DEFAULT '{}',
  implementation_path  text NOT NULL,
  sandbox_required     boolean NOT NULL DEFAULT true,
  auth_required        boolean NOT NULL DEFAULT false,
  auth_keys            text[],
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  disabled_at          timestamptz,
  created_by_skill_id  uuid,
  CONSTRAINT tool_registry_category_check CHECK (category IN (
    'shell', 'file', 'web', 'memory', 'hitl', 'git', 'custom',
    'web-search', 'web-browse', 'web-fetch',
    'career-portals', 'career-pdf', 'career-stories', 'career-negotiation',
    'creator-compose', 'creator-voice', 'creator-swipe',
    'creator-collab', 'creator-publish'
  ))
);

-- ── skill_library (per-user captured skills) ───────────────────────────────
-- Embedding dim is 1536 (text-embedding-3-small via LiteLLM); distinct from
-- agent_memory_long's 768-dim Gemini embeddings.
CREATE TABLE IF NOT EXISTS public.skill_library (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  goal_type       text NOT NULL,
  title           text NOT NULL,
  description     text NOT NULL,
  embedding       vector(1536),
  plan_template   jsonb NOT NULL DEFAULT '{}',
  required_tools  text[],
  status          skill_status NOT NULL DEFAULT 'generated',
  scope           skill_scope  NOT NULL DEFAULT 'user',
  success_count   int NOT NULL DEFAULT 1,
  failure_count   int NOT NULL DEFAULT 0,
  last_used_at    timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- ── cross_user_skills (promoted, PII-scrubbed) ─────────────────────────────
CREATE TABLE IF NOT EXISTS public.cross_user_skills (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_skill_id uuid REFERENCES public.skill_library(id) ON DELETE SET NULL,
  goal_type       text NOT NULL,
  title           text NOT NULL,
  description     text NOT NULL,
  embedding       vector(1536),
  plan_template   jsonb NOT NULL DEFAULT '{}',
  required_tools  text[],
  promoted_at     timestamptz NOT NULL DEFAULT now(),
  adoption_count  int NOT NULL DEFAULT 0
);

-- Deferred FK for tool_registry.created_by_skill_id → skill_library.id
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'tool_registry_created_by_skill_id_fkey'
      AND table_name = 'tool_registry'
  ) THEN
    ALTER TABLE public.tool_registry
      ADD CONSTRAINT tool_registry_created_by_skill_id_fkey
      FOREIGN KEY (created_by_skill_id)
      REFERENCES public.skill_library(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- ── skill_requests (self-PR loop) ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.skill_requests (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id              uuid NOT NULL REFERENCES public.agent_runs(id) ON DELETE CASCADE,
  user_id             uuid NOT NULL REFERENCES public.profiles(id)   ON DELETE CASCADE,
  description         text NOT NULL,
  proposed_signature  jsonb NOT NULL DEFAULT '{}',
  status              text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'coding', 'pr_open', 'merged', 'rejected')),
  pr_url              text,
  created_at          timestamptz NOT NULL DEFAULT now()
);

-- ── score_runs + score_dimensions (10-dimension scoring engine) ────────────
CREATE TABLE IF NOT EXISTS public.score_runs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  product         text NOT NULL CHECK (product IN ('career', 'creator')),
  subject_type    text NOT NULL,
  subject_id      uuid NOT NULL,
  overall_score   numeric(4,2)
                    CHECK (overall_score IS NULL OR (overall_score >= 0 AND overall_score <= 5)),
  overall_grade   text CHECK (overall_grade IN ('A','B','C','D','F')),
  rubric_version  text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT score_runs_unique
    UNIQUE (user_id, product, subject_type, subject_id, rubric_version)
);

CREATE TABLE IF NOT EXISTS public.score_dimensions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  score_run_id    uuid NOT NULL REFERENCES public.score_runs(id) ON DELETE CASCADE,
  dimension       text NOT NULL,
  weight          numeric(3,2) NOT NULL CHECK (weight >= 0 AND weight <= 1),
  raw_score       numeric(4,2) NOT NULL CHECK (raw_score >= 0 AND raw_score <= 5),
  weighted_score  numeric(5,2) NOT NULL CHECK (weighted_score >= 0 AND weighted_score <= 5),
  rationale       text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- ── operator_alerts ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.operator_alerts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  product       text NOT NULL CHECK (product IN ('career', 'creator', 'platform')),
  alert_kind    text NOT NULL,
  severity      text NOT NULL DEFAULT 'info'
                  CHECK (severity IN ('info', 'warn', 'error')),
  subject_table text,
  subject_id    uuid,
  message       text NOT NULL,
  details       jsonb NOT NULL DEFAULT '{}',
  resolved_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT operator_alerts_dedupe
    UNIQUE (user_id, alert_kind, subject_table, subject_id)
);

-- ── pattern_bank (reusable knowledge per user) ─────────────────────────────
CREATE TABLE IF NOT EXISTS public.pattern_bank (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  product        text NOT NULL CHECK (product IN ('career', 'creator')),
  pattern_type   text NOT NULL,
  title          text NOT NULL,
  body           jsonb NOT NULL,
  tags           text[] NOT NULL DEFAULT '{}',
  source_url     text,
  source_run_id  uuid REFERENCES public.agent_runs(id) ON DELETE SET NULL,
  use_count      int NOT NULL DEFAULT 0,
  last_used_at   timestamptz,
  embedding      vector(1536),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- ── companies (curated portal seed for FLEET CAREER) ───────────────────────
CREATE TABLE IF NOT EXISTS public.companies (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name              text NOT NULL UNIQUE,
  archetype         text,
  greenhouse_token  text,
  lever_slug        text,
  workday_tenant    text,
  career_url        text,
  notes             text,
  enabled           boolean NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- ── jobs (global job pool) ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.jobs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source          text NOT NULL CHECK (source IN ('greenhouse','lever','workday','linkedin','manual')),
  source_id       text,
  url             text NOT NULL,
  title           text NOT NULL,
  company         text NOT NULL,
  company_id      uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  location        text,
  remote          text CHECK (remote IN ('remote','hybrid','onsite')),
  level           text CHECK (level IN ('entry','mid','senior','staff','principal')),
  salary_min      int,
  salary_max      int,
  salary_currency text DEFAULT 'USD',
  posted_at       timestamptz,
  visa            boolean,
  employer_tier   text,
  jd              text,
  tags            text[] NOT NULL DEFAULT '{}',
  skills          jsonb  NOT NULL DEFAULT '[]'::jsonb,
  archetype       text,
  ingested_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT jobs_unique_source UNIQUE (source, source_id)
);

-- ── match_scores ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.match_scores (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  resume_id     uuid NOT NULL,            -- FK added below after user_resumes exists
  job_id        uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  score         numeric(5,2) NOT NULL CHECK (score >= 0 AND score <= 100),
  -- score_run_id is intentionally a plain uuid (no FK) — see migration 036b
  -- header rationale.
  score_run_id  uuid,
  computed_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT match_scores_unique UNIQUE (user_id, resume_id, job_id)
);

-- ── user_resumes ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_resumes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL,
  name          text NOT NULL,
  source        user_resume_source NOT NULL DEFAULT 'upload',
  storage_path  text,
  raw_text      text,
  ats_score     numeric(5,2),
  is_primary    boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Now bind the deferred FK match_scores.resume_id → user_resumes.id
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'match_scores_resume_id_fkey'
      AND table_name = 'match_scores'
  ) THEN
    ALTER TABLE public.match_scores
      ADD CONSTRAINT match_scores_resume_id_fkey
      FOREIGN KEY (resume_id)
      REFERENCES public.user_resumes(id)
      ON DELETE CASCADE;
  END IF;
END $$;

-- ── application_tracker ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.application_tracker (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL,
  run_id              uuid,
  job_title           text NOT NULL,
  company             text NOT NULL,
  job_url             text,
  status              application_status NOT NULL DEFAULT 'saved',
  notes               text,
  last_action_at      timestamptz,
  next_action_due_at  timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- ── networking_contacts ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.networking_contacts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL,
  name            text NOT NULL,
  title           text,
  company         text,
  profile_url     text,
  relevance_score numeric(5,2),
  source          networking_source NOT NULL DEFAULT 'manual',
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ── brand_voice_profiles (creator) ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.brand_voice_profiles (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name                text NOT NULL,
  archetype           text,
  niches              text[] NOT NULL DEFAULT '{}',
  voice_attributes    jsonb,
  audience_archetype  text,
  posting_cadence     jsonb,
  goals               jsonb,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT brand_voice_profiles_user_name_uq UNIQUE (user_id, name)
);

-- ── creator_posts ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.creator_posts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  voice_profile_id  uuid REFERENCES public.brand_voice_profiles(id) ON DELETE SET NULL,
  platform          text NOT NULL,
  body              text NOT NULL,
  hashtags          text[] NOT NULL DEFAULT '{}',
  media_assets      jsonb NOT NULL DEFAULT '[]'::jsonb,
  status            creator_post_status NOT NULL DEFAULT 'draft',
  scheduled_for     timestamptz,
  posted_at         timestamptz,
  external_post_id  text,
  external_post_url text,
  metrics           jsonb,
  copy_payload      jsonb,
  source_run_id     uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- ── brand_collabs ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.brand_collabs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  brand_name          text NOT NULL,
  brand_url           text,
  contact_name        text,
  contact_email       text,
  pitch_status        brand_collab_status NOT NULL DEFAULT 'drafted',
  proposed_terms      jsonb,
  agreed_terms        jsonb,
  pitch_thread        jsonb NOT NULL DEFAULT '[]'::jsonb,
  next_action_due_at  timestamptz,
  source_run_id       uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- ── platform_constraints (public lookup, real values) ──────────────────────
CREATE TABLE IF NOT EXISTS public.platform_constraints (
  platform            text PRIMARY KEY,
  caption_max         int  NOT NULL,
  hashtag_max         int  NOT NULL DEFAULT 0,
  media_aspect_ratios text[] NOT NULL DEFAULT '{}',
  media_max_size_mb   int,
  rate_limit_per_day  int
);

-- ── LangGraph checkpointer (ADR-020) ───────────────────────────────────────
-- DDL copied verbatim from langgraph-checkpoint-postgres==3.0.5
-- (langgraph/checkpoint/postgres/base.py).
CREATE TABLE IF NOT EXISTS langgraph.checkpoints (
    thread_id            TEXT NOT NULL,
    checkpoint_ns        TEXT NOT NULL DEFAULT '',
    checkpoint_id        TEXT NOT NULL,
    parent_checkpoint_id TEXT,
    type                 TEXT,
    checkpoint           JSONB NOT NULL,
    metadata             JSONB NOT NULL DEFAULT '{}',
    PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id)
);

CREATE TABLE IF NOT EXISTS langgraph.checkpoint_blobs (
    thread_id     TEXT   NOT NULL,
    checkpoint_ns TEXT   NOT NULL DEFAULT '',
    channel       TEXT   NOT NULL,
    version       TEXT   NOT NULL,
    type          TEXT   NOT NULL,
    blob          BYTEA,
    PRIMARY KEY (thread_id, checkpoint_ns, channel, version)
);

CREATE TABLE IF NOT EXISTS langgraph.checkpoint_writes (
    thread_id     TEXT    NOT NULL,
    checkpoint_ns TEXT    NOT NULL DEFAULT '',
    checkpoint_id TEXT    NOT NULL,
    task_id       TEXT    NOT NULL,
    task_path     TEXT    NOT NULL DEFAULT '',
    idx           INTEGER NOT NULL,
    channel       TEXT    NOT NULL,
    type          TEXT,
    blob          BYTEA   NOT NULL,
    PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
);

CREATE TABLE IF NOT EXISTS langgraph.checkpoint_migrations (
    v INTEGER PRIMARY KEY
);

-- ── Agno session storage (legacy compat — see ADR-020 + migration 014) ─────
CREATE TABLE IF NOT EXISTS agno_sessions.agno_agent_sessions (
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

CREATE TABLE IF NOT EXISTS agno_sessions.agno_team_sessions (
  session_id    text PRIMARY KEY,
  team_id       text,
  user_id       text,
  memory        jsonb,
  session_data  jsonb,
  extra_data    jsonb,
  created_at    bigint,
  updated_at    bigint
);

CREATE TABLE IF NOT EXISTS agno_sessions.agno_memories (
  memory_id   text PRIMARY KEY,
  memory      text NOT NULL,
  topics      jsonb,
  input       text,
  user_id     text,
  agent_id    text,
  team_id     text,
  updated_at  bigint
);

-- ============================================================================
-- 5. Indexes
-- ============================================================================

-- profiles
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);

-- goals
CREATE INDEX IF NOT EXISTS idx_goals_user_id ON public.goals(user_id);
CREATE INDEX IF NOT EXISTS idx_goals_status  ON public.goals(status);

-- agent_runs (§4.3 — including the new (status, last_heartbeat_at DESC))
CREATE INDEX IF NOT EXISTS idx_agent_runs_user             ON public.agent_runs(user_id);
CREATE INDEX IF NOT EXISTS idx_agent_runs_status           ON public.agent_runs(status);
CREATE INDEX IF NOT EXISTS idx_agent_runs_user_status      ON public.agent_runs(user_id, status);
CREATE INDEX IF NOT EXISTS idx_agent_runs_status_updated   ON public.agent_runs(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_agent_runs_status_heartbeat ON public.agent_runs(status, last_heartbeat_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_runs_goal_type        ON public.agent_runs(goal_type);
CREATE INDEX IF NOT EXISTS idx_agent_runs_updated_at       ON public.agent_runs(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_runs_agno_session     ON public.agent_runs(agno_session_id);
CREATE INDEX IF NOT EXISTS idx_agent_runs_wait_ref         ON public.agent_runs(wait_ref) WHERE wait_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_agent_runs_wait_reason      ON public.agent_runs(wait_reason) WHERE wait_reason <> 'none';
CREATE INDEX IF NOT EXISTS idx_agent_runs_next_tick_at     ON public.agent_runs(next_tick_at) WHERE next_tick_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_agent_runs_next_action_eta  ON public.agent_runs(next_action_eta) WHERE next_action_eta IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_agent_runs_thread_id ON public.agent_runs(thread_id) WHERE thread_id IS NOT NULL;

-- agent_steps
CREATE INDEX IF NOT EXISTS idx_agent_steps_run_id  ON public.agent_steps(run_id);
CREATE INDEX IF NOT EXISTS idx_agent_steps_user_id ON public.agent_steps(user_id);
CREATE INDEX IF NOT EXISTS idx_agent_steps_node_id ON public.agent_steps(node_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_steps_idempotency_key
  ON public.agent_steps(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- agent_observations
CREATE INDEX IF NOT EXISTS idx_agent_obs_thought_fts
  ON public.agent_observations USING GIN (to_tsvector('english', thought));
CREATE INDEX IF NOT EXISTS idx_agent_obs_run_id    ON public.agent_observations(run_id);
CREATE INDEX IF NOT EXISTS idx_agent_obs_user_id   ON public.agent_observations(user_id);
CREATE INDEX IF NOT EXISTS idx_agent_obs_tick      ON public.agent_observations(run_id, tick);
CREATE INDEX IF NOT EXISTS idx_agent_obs_node_id   ON public.agent_observations(node_id);
CREATE INDEX IF NOT EXISTS idx_agent_obs_created   ON public.agent_observations(created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_agent_observations_idem
  ON public.agent_observations(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- agent_memory_short / agent_memory_long
CREATE INDEX IF NOT EXISTS idx_mem_short_user_run   ON public.agent_memory_short(user_id, run_id);
CREATE INDEX IF NOT EXISTS idx_mem_short_expires_at ON public.agent_memory_short(expires_at);

CREATE INDEX IF NOT EXISTS idx_mem_long_hnsw
  ON public.agent_memory_long
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
CREATE INDEX IF NOT EXISTS idx_mem_long_ivfflat
  ON public.agent_memory_long
  USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);
CREATE INDEX IF NOT EXISTS idx_mem_long_user_kind   ON public.agent_memory_long(user_id, kind);
CREATE INDEX IF NOT EXISTS idx_mem_long_deleted     ON public.agent_memory_long(user_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_mem_long_source_run  ON public.agent_memory_long(source_run_id);

-- approval_queue
CREATE INDEX IF NOT EXISTS idx_approval_user_status ON public.approval_queue(user_id, status);
CREATE INDEX IF NOT EXISTS idx_approval_run_id      ON public.approval_queue(run_id);
CREATE INDEX IF NOT EXISTS idx_approval_expires_at  ON public.approval_queue(expires_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_approval_created_at  ON public.approval_queue(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_approval_run_card
  ON public.approval_queue (run_id, created_at DESC)
  WHERE action_type = 'copy_paste_card';
CREATE UNIQUE INDEX IF NOT EXISTS uidx_approval_queue_action_id
  ON public.approval_queue(action_id)
  WHERE action_id IS NOT NULL;

-- agent_questions
CREATE INDEX IF NOT EXISTS idx_agent_questions_user_status ON public.agent_questions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_agent_questions_run_id      ON public.agent_questions(run_id);
CREATE INDEX IF NOT EXISTS idx_agent_questions_expires     ON public.agent_questions(expires_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_agent_questions_created     ON public.agent_questions(created_at DESC);

-- usage_events
CREATE INDEX IF NOT EXISTS idx_usage_events_user_id   ON public.usage_events(user_id);
CREATE INDEX IF NOT EXISTS idx_usage_events_run_id    ON public.usage_events(run_id);
CREATE INDEX IF NOT EXISTS idx_usage_events_category  ON public.usage_events(category);
CREATE INDEX IF NOT EXISTS idx_usage_events_occurred  ON public.usage_events(occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_events_month
  ON public.usage_events(user_id, date_trunc('month', (occurred_at AT TIME ZONE 'UTC')));

-- guardrail_events
CREATE INDEX IF NOT EXISTS idx_guardrail_user_id   ON public.guardrail_events(user_id);
CREATE INDEX IF NOT EXISTS idx_guardrail_run_id    ON public.guardrail_events(run_id);
CREATE INDEX IF NOT EXISTS idx_guardrail_category  ON public.guardrail_events(category);
CREATE INDEX IF NOT EXISTS idx_guardrail_severity  ON public.guardrail_events(severity) WHERE severity IN ('warn','block');
CREATE INDEX IF NOT EXISTS idx_guardrail_occurred  ON public.guardrail_events(occurred_at DESC);

-- media_assets
CREATE INDEX IF NOT EXISTS idx_media_assets_user_kind    ON public.media_assets(user_id, kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_assets_user_created ON public.media_assets(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_assets_run_id       ON public.media_assets(run_id);
CREATE INDEX IF NOT EXISTS idx_media_assets_approval_id  ON public.media_assets(approval_id);
CREATE INDEX IF NOT EXISTS idx_media_assets_status       ON public.media_assets(status);

-- tool_registry
CREATE INDEX IF NOT EXISTS idx_tool_registry_category ON public.tool_registry(category);
CREATE INDEX IF NOT EXISTS idx_tool_registry_name     ON public.tool_registry(name);
CREATE INDEX IF NOT EXISTS idx_tool_registry_active   ON public.tool_registry(name) WHERE disabled_at IS NULL;

-- skill_library
CREATE INDEX IF NOT EXISTS idx_skill_library_hnsw
  ON public.skill_library
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
CREATE INDEX IF NOT EXISTS idx_skill_library_user_goal   ON public.skill_library(user_id, goal_type);
CREATE INDEX IF NOT EXISTS idx_skill_library_user_id     ON public.skill_library(user_id);
CREATE INDEX IF NOT EXISTS idx_skill_library_user_status ON public.skill_library(user_id, status);

-- cross_user_skills
CREATE INDEX IF NOT EXISTS idx_cross_skills_hnsw
  ON public.cross_user_skills
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
CREATE INDEX IF NOT EXISTS idx_cross_skills_goal_type   ON public.cross_user_skills(goal_type);
CREATE INDEX IF NOT EXISTS idx_cross_skills_promoted_at ON public.cross_user_skills(promoted_at DESC);

-- skill_requests
CREATE INDEX IF NOT EXISTS idx_skill_requests_run_id  ON public.skill_requests(run_id);
CREATE INDEX IF NOT EXISTS idx_skill_requests_user_id ON public.skill_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_skill_requests_status
  ON public.skill_requests(status)
  WHERE status IN ('pending', 'coding', 'pr_open');

-- score_runs / score_dimensions
CREATE INDEX IF NOT EXISTS idx_score_runs_user_product
  ON public.score_runs(user_id, product, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_score_runs_subject
  ON public.score_runs(subject_type, subject_id);
CREATE INDEX IF NOT EXISTS idx_score_dimensions_run ON public.score_dimensions(score_run_id);
CREATE INDEX IF NOT EXISTS idx_score_dimensions_dim ON public.score_dimensions(dimension);

-- operator_alerts
CREATE INDEX IF NOT EXISTS idx_operator_alerts_user_open
  ON public.operator_alerts(user_id, created_at DESC)
  WHERE resolved_at IS NULL;

-- pattern_bank
CREATE INDEX IF NOT EXISTS idx_pattern_bank_ivfflat
  ON public.pattern_bank
  USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);
CREATE INDEX IF NOT EXISTS idx_pattern_bank_user_product ON public.pattern_bank(user_id, product);
CREATE INDEX IF NOT EXISTS idx_pattern_bank_user_type    ON public.pattern_bank(user_id, pattern_type);
CREATE INDEX IF NOT EXISTS idx_pattern_bank_tags         ON public.pattern_bank USING gin (tags);

-- companies
CREATE INDEX IF NOT EXISTS idx_companies_archetype  ON public.companies(archetype);
CREATE INDEX IF NOT EXISTS idx_companies_greenhouse ON public.companies(greenhouse_token) WHERE greenhouse_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_companies_lever      ON public.companies(lever_slug)       WHERE lever_slug IS NOT NULL;

-- jobs
CREATE INDEX IF NOT EXISTS idx_jobs_source_id  ON public.jobs(source, source_id);
CREATE INDEX IF NOT EXISTS idx_jobs_company    ON public.jobs(company);
CREATE INDEX IF NOT EXISTS idx_jobs_company_id ON public.jobs(company_id);
CREATE INDEX IF NOT EXISTS idx_jobs_archetype  ON public.jobs(archetype);
CREATE INDEX IF NOT EXISTS idx_jobs_posted_at  ON public.jobs(posted_at DESC);

-- match_scores
CREATE INDEX IF NOT EXISTS idx_match_scores_user_score ON public.match_scores(user_id, score DESC);
CREATE INDEX IF NOT EXISTS idx_match_scores_job        ON public.match_scores(job_id);
CREATE INDEX IF NOT EXISTS idx_match_scores_resume     ON public.match_scores(resume_id);

-- user_resumes
CREATE INDEX IF NOT EXISTS idx_user_resumes_user_id ON public.user_resumes(user_id);
CREATE INDEX IF NOT EXISTS idx_user_resumes_primary ON public.user_resumes(user_id, is_primary);

-- application_tracker
CREATE INDEX IF NOT EXISTS idx_application_tracker_user_id ON public.application_tracker(user_id);
CREATE INDEX IF NOT EXISTS idx_application_tracker_status  ON public.application_tracker(user_id, status);

-- networking_contacts
CREATE INDEX IF NOT EXISTS idx_networking_user_id ON public.networking_contacts(user_id);

-- creator tables
CREATE INDEX IF NOT EXISTS idx_brand_voice_user_id        ON public.brand_voice_profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_creator_posts_user_id      ON public.creator_posts(user_id);
CREATE INDEX IF NOT EXISTS idx_creator_posts_user_status  ON public.creator_posts(user_id, status);
CREATE INDEX IF NOT EXISTS idx_creator_posts_scheduled    ON public.creator_posts(user_id, scheduled_for) WHERE status = 'scheduled';
CREATE INDEX IF NOT EXISTS idx_brand_collabs_user_id      ON public.brand_collabs(user_id);
CREATE INDEX IF NOT EXISTS idx_brand_collabs_status       ON public.brand_collabs(user_id, pitch_status);

-- LangGraph
CREATE INDEX IF NOT EXISTS idx_lg_checkpoints_thread       ON langgraph.checkpoints (thread_id, checkpoint_ns);
CREATE INDEX IF NOT EXISTS idx_lg_checkpoint_blobs_thread  ON langgraph.checkpoint_blobs (thread_id, checkpoint_ns, channel);
CREATE INDEX IF NOT EXISTS idx_lg_checkpoint_writes_thread ON langgraph.checkpoint_writes (thread_id, checkpoint_ns, checkpoint_id);

-- agno_sessions
CREATE INDEX IF NOT EXISTS idx_agno_agent_sessions_user
  ON agno_sessions.agno_agent_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_agno_agent_sessions_team
  ON agno_sessions.agno_agent_sessions(team_session_id) WHERE team_session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_agno_team_sessions_user
  ON agno_sessions.agno_team_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_agno_team_sessions_team
  ON agno_sessions.agno_team_sessions(team_id);
CREATE INDEX IF NOT EXISTS idx_agno_memories_user
  ON agno_sessions.agno_memories(user_id);
CREATE INDEX IF NOT EXISTS idx_agno_memories_agent
  ON agno_sessions.agno_memories(agent_id);

-- ============================================================================
-- 6. Functions + triggers
-- ============================================================================

-- ── agent_runs.goal ↔ goal_type sync (compat — see migration 018) ──────────
CREATE OR REPLACE FUNCTION public.fn_agent_runs_sync_goal()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.goal IS NOT NULL AND NEW.goal_type IS NULL THEN
    BEGIN
      NEW.goal_type := NEW.goal::agent_goal_type;
    EXCEPTION WHEN invalid_text_representation THEN
      NEW.goal_type := 'user_defined';
    END;
  END IF;
  IF NEW.goal_type IS NOT NULL AND NEW.goal IS NULL THEN
    NEW.goal := NEW.goal_type::text;
  END IF;
  IF NEW.created_at IS NOT NULL AND NEW.started_at IS NULL THEN
    NEW.started_at := NEW.created_at;
  END IF;
  IF NEW.started_at IS NOT NULL AND NEW.created_at IS NULL THEN
    NEW.created_at := NEW.started_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_agent_runs_sync_goal ON public.agent_runs;
CREATE TRIGGER trg_agent_runs_sync_goal
  BEFORE INSERT OR UPDATE ON public.agent_runs
  FOR EACH ROW EXECUTE FUNCTION public.fn_agent_runs_sync_goal();

-- ── agent_steps compat fill (migration 018) ────────────────────────────────
-- Python idempotency layer inserts (run_id, step_name, status, idempotency_key,
-- input_json, ...) without filling (node_id, user_id, tick, outcome,
-- started_at). Trigger fills them so the original NOT-NULL contract holds.
CREATE OR REPLACE FUNCTION public.fn_agent_steps_compat_fill()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_tick integer;
BEGIN
  IF NEW.node_id IS NULL AND NEW.step_name IS NOT NULL THEN
    NEW.node_id := NEW.step_name;
  END IF;
  IF NEW.node_id IS NULL THEN
    NEW.node_id := 'unknown';
  END IF;
  IF NEW.user_id IS NULL AND NEW.run_id IS NOT NULL THEN
    SELECT user_id INTO NEW.user_id FROM public.agent_runs WHERE id = NEW.run_id LIMIT 1;
  END IF;
  IF NEW.user_id IS NULL THEN
    NEW.user_id := '00000000-0000-0000-0000-000000000000'::uuid;
  END IF;
  IF NEW.tick IS NULL THEN
    SELECT COALESCE(MAX(tick) + 1, 0) INTO v_tick
      FROM public.agent_steps WHERE run_id = NEW.run_id;
    NEW.tick := v_tick;
  END IF;
  IF NEW.outcome IS NULL THEN
    NEW.outcome := 'ok';
  END IF;
  IF NEW.started_at IS NULL THEN
    NEW.started_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_agent_steps_compat ON public.agent_steps;
CREATE TRIGGER trg_agent_steps_compat
  BEFORE INSERT ON public.agent_steps
  FOR EACH ROW EXECUTE FUNCTION public.fn_agent_steps_compat_fill();

-- ── agent_observations compat fill (migration 018) ─────────────────────────
-- Maps the Python flat write (stage/kind/content_json/output_json) to the
-- ADR-009 NOT-NULL columns (node_id/user_id/tick/thought/action/outcome).
CREATE OR REPLACE FUNCTION public.fn_obs_compat_fill()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_tick    integer;
  v_content jsonb;
BEGIN
  IF NEW.node_id IS NULL AND NEW.stage IS NOT NULL THEN
    NEW.node_id := NEW.stage;
  END IF;
  IF NEW.node_id IS NULL THEN
    NEW.node_id := 'unknown';
  END IF;

  IF NEW.user_id IS NULL AND NEW.run_id IS NOT NULL THEN
    SELECT user_id INTO NEW.user_id
      FROM public.agent_runs WHERE id = NEW.run_id LIMIT 1;
  END IF;
  IF NEW.user_id IS NULL THEN
    NEW.user_id := '00000000-0000-0000-0000-000000000000'::uuid;
  END IF;

  IF NEW.tick IS NULL THEN
    SELECT COALESCE(MAX(tick) + 1, 0) INTO v_tick
      FROM public.agent_observations WHERE run_id = NEW.run_id;
    NEW.tick := v_tick;
  END IF;

  IF NEW.thought IS NULL THEN
    IF NEW.content_json IS NOT NULL THEN
      BEGIN
        v_content := NEW.content_json::jsonb;
        NEW.thought := COALESCE(
          v_content->>'thought',
          v_content->>'halt_reason',
          v_content->>'plan_summary',
          v_content->>'event',
          left(NEW.content_json, 200)
        );
      EXCEPTION WHEN others THEN
        NEW.thought := left(NEW.content_json, 200);
      END;
    ELSE
      NEW.thought := COALESCE(NEW.stage, NEW.kind, 'agent observation');
    END IF;
  END IF;
  IF char_length(NEW.thought) > 200 THEN
    NEW.thought := left(NEW.thought, 197) || '...';
  END IF;
  IF NEW.thought IS NULL OR NEW.thought = '' THEN
    NEW.thought := COALESCE(NEW.stage, 'agent observation');
    IF char_length(NEW.thought) > 200 THEN
      NEW.thought := left(NEW.thought, 197) || '...';
    END IF;
  END IF;

  IF NEW.action IS NULL OR NEW.action = '{}'::jsonb THEN
    CASE NEW.kind
      WHEN 'action' THEN
        NEW.action := COALESCE(NEW.content_json::jsonb, '{}'::jsonb);
      ELSE
        NEW.action := COALESCE(NEW.action, '{}'::jsonb);
    END CASE;
  END IF;
  IF NEW.outcome IS NULL OR NEW.outcome = '{}'::jsonb THEN
    CASE NEW.kind
      WHEN 'outcome' THEN
        NEW.outcome := COALESCE(NEW.output_json::jsonb, '{"ok": true}'::jsonb);
      ELSE
        NEW.outcome := COALESCE(NEW.outcome, '{}'::jsonb);
    END CASE;
  END IF;

  IF NEW.created_at IS NULL AND NEW.observed_at IS NOT NULL THEN
    NEW.created_at := NEW.observed_at;
  END IF;
  IF NEW.created_at IS NULL THEN
    NEW.created_at := now();
  END IF;
  IF NEW.observed_at IS NULL THEN
    NEW.observed_at := NEW.created_at;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_obs_compat ON public.agent_observations;
CREATE TRIGGER trg_obs_compat
  BEFORE INSERT ON public.agent_observations
  FOR EACH ROW EXECUTE FUNCTION public.fn_obs_compat_fill();

-- ── updated_at touch trigger (shared across creator/pattern_bank/media) ────
CREATE OR REPLACE FUNCTION public.fn_touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pattern_bank_touch_updated_at ON public.pattern_bank;
CREATE TRIGGER trg_pattern_bank_touch_updated_at
  BEFORE UPDATE ON public.pattern_bank
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_media_assets_updated_at ON public.media_assets;
CREATE TRIGGER trg_media_assets_updated_at
  BEFORE UPDATE ON public.media_assets
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_brand_voice_profiles_updated_at ON public.brand_voice_profiles;
CREATE TRIGGER trg_brand_voice_profiles_updated_at
  BEFORE UPDATE ON public.brand_voice_profiles
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_creator_posts_updated_at ON public.creator_posts;
CREATE TRIGGER trg_creator_posts_updated_at
  BEFORE UPDATE ON public.creator_posts
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();

DROP TRIGGER IF EXISTS trg_brand_collabs_updated_at ON public.brand_collabs;
CREATE TRIGGER trg_brand_collabs_updated_at
  BEFORE UPDATE ON public.brand_collabs
  FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();

-- ── pattern_bank_match RPC (cosine similarity over user patterns) ──────────
CREATE OR REPLACE FUNCTION public.pattern_bank_match(
  query_embedding  vector(1536),
  match_user_id    uuid,
  match_product    text DEFAULT NULL,
  match_count      int  DEFAULT 5
)
RETURNS TABLE (
  id            uuid,
  product       text,
  pattern_type  text,
  title         text,
  body          jsonb,
  tags          text[],
  use_count     int,
  similarity    real
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    pb.id,
    pb.product,
    pb.pattern_type,
    pb.title,
    pb.body,
    pb.tags,
    pb.use_count,
    1 - (pb.embedding <=> query_embedding) AS similarity
  FROM public.pattern_bank pb
  WHERE pb.user_id = match_user_id
    AND pb.embedding IS NOT NULL
    AND (match_product IS NULL OR pb.product = match_product)
  ORDER BY pb.embedding <=> query_embedding
  LIMIT match_count;
$$;

-- ============================================================================
-- 7. Row-Level Security
-- ============================================================================

ALTER TABLE public.profiles              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goals                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_runs            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_steps           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_observations    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_memory_short    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_memory_long     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_queue        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_questions       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_events          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardrail_events      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_assets          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tool_registry         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_library         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cross_user_skills     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_requests        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.score_runs            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.score_dimensions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operator_alerts       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pattern_bank          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companies             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_scores          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_resumes          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_tracker   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.networking_contacts   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brand_voice_profiles  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_posts         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brand_collabs         ENABLE ROW LEVEL SECURITY;
-- platform_constraints intentionally PUBLIC (read-only lookup table).
-- LangGraph + agno_sessions schemas are service-role-only (RLS not enabled).

-- ── User-isolation policies ─────────────────────────────────────────────────
DO $$ BEGIN
  CREATE POLICY "profiles_own_profile" ON public.profiles
    FOR ALL USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "goals_user_isolation" ON public.goals
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "agent_runs_user_isolation" ON public.agent_runs
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "agent_steps_user_isolation" ON public.agent_steps
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "agent_observations_user_isolation" ON public.agent_observations
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "agent_memory_short_user_isolation" ON public.agent_memory_short
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "agent_memory_long_user_isolation" ON public.agent_memory_long
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "approval_queue_user_isolation" ON public.approval_queue
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "agent_questions_user_isolation" ON public.agent_questions
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "usage_events_user_isolation" ON public.usage_events
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "guardrail_events_user_isolation" ON public.guardrail_events
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "media_assets_select_own" ON public.media_assets
    FOR SELECT USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "media_assets_insert_own" ON public.media_assets
    FOR INSERT WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "media_assets_update_own" ON public.media_assets
    FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "media_assets_delete_own" ON public.media_assets
    FOR DELETE USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- tool_registry: read all authenticated; write service-role only
DO $$ BEGIN
  CREATE POLICY "tool_registry_read_authenticated" ON public.tool_registry
    FOR SELECT TO authenticated USING (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- skill_library / skill_requests
DO $$ BEGIN
  CREATE POLICY "skill_library_user_isolation" ON public.skill_library
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- cross_user_skills: read all authenticated; promotion writes are service-role
DO $$ BEGIN
  CREATE POLICY "cross_user_skills_read_authenticated" ON public.cross_user_skills
    FOR SELECT TO authenticated USING (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "skill_requests_user_read" ON public.skill_requests
    FOR SELECT USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- score_runs / score_dimensions / operator_alerts / pattern_bank
DO $$ BEGIN
  CREATE POLICY "score_runs_owner" ON public.score_runs
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "score_dimensions_owner" ON public.score_dimensions
    FOR ALL USING (
      EXISTS (
        SELECT 1 FROM public.score_runs sr
        WHERE sr.id = score_dimensions.score_run_id
          AND sr.user_id = auth.uid()
      )
    ) WITH CHECK (
      EXISTS (
        SELECT 1 FROM public.score_runs sr
        WHERE sr.id = score_dimensions.score_run_id
          AND sr.user_id = auth.uid()
      )
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "operator_alerts_owner" ON public.operator_alerts
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "pattern_bank_owner" ON public.pattern_bank
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- companies: global read, service-role write
DO $$ BEGIN
  CREATE POLICY "companies_read_all" ON public.companies
    FOR SELECT USING (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- jobs: global read, service-role write
DO $$ BEGIN
  CREATE POLICY "jobs_read_all" ON public.jobs
    FOR SELECT USING (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- match_scores
DO $$ BEGIN
  CREATE POLICY "match_scores_owner" ON public.match_scores
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- jobright (user_id-scoped, no FK; matches migration 033)
DO $$ BEGIN
  CREATE POLICY "user_resumes_owner" ON public.user_resumes
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "application_tracker_owner" ON public.application_tracker
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "networking_contacts_owner" ON public.networking_contacts
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- creator
DO $$ BEGIN
  CREATE POLICY "brand_voice_profiles_owner" ON public.brand_voice_profiles
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "creator_posts_owner" ON public.creator_posts
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "brand_collabs_owner" ON public.brand_collabs
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================================
-- 8. Grants
-- ============================================================================

-- LangGraph (service-role only; explicit for clarity)
GRANT USAGE ON SCHEMA langgraph TO service_role;
GRANT ALL ON ALL TABLES    IN SCHEMA langgraph TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA langgraph TO service_role;

-- Public read on platform_constraints, companies, jobs
GRANT SELECT ON public.platform_constraints TO anon, authenticated;
GRANT SELECT ON public.companies            TO authenticated, anon;
GRANT SELECT ON public.jobs                 TO authenticated, anon;

-- Service-role explicit grants on internal-write tables
GRANT ALL ON public.tool_registry      TO service_role;
GRANT ALL ON public.skill_library      TO service_role;
GRANT ALL ON public.cross_user_skills  TO service_role;
GRANT ALL ON public.skill_requests     TO service_role;
GRANT ALL ON public.score_runs         TO service_role;
GRANT ALL ON public.score_dimensions   TO service_role;
GRANT ALL ON public.operator_alerts    TO service_role;
GRANT ALL ON public.pattern_bank       TO service_role;
GRANT ALL ON public.companies          TO service_role;
GRANT ALL ON public.jobs               TO service_role;
GRANT ALL ON public.match_scores       TO service_role;

-- ============================================================================
-- 9. Seed data
-- ============================================================================

-- ── tool_registry seeds (B2-B6 + Fleet CAREER + Fleet CREATOR) ─────────────
INSERT INTO public.tool_registry
  (name, version, category, description, implementation_path,
   sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
  -- Core tools
  ('bash_exec',      '1.0.0', 'shell',  'Execute a bash command inside the DockerSandbox.',
   'rova_agent.tools.registry.bash_exec:BashExecTool',     true,  false, ARRAY[]::text[], now()),
  ('file_read',      '1.0.0', 'file',   'Read a file from the sandbox filesystem.',
   'rova_agent.tools.registry.file_read:FileReadTool',     true,  false, ARRAY[]::text[], now()),
  ('file_write',     '1.0.0', 'file',   'Write content to a path inside the sandbox workspace.',
   'rova_agent.tools.registry.file_write:FileWriteTool',   true,  false, ARRAY[]::text[], now()),
  ('file_edit',      '1.0.0', 'file',   'Replace a specific string in a sandbox file.',
   'rova_agent.tools.registry.file_edit:FileEditTool',     true,  false, ARRAY[]::text[], now()),
  ('web_search',     '1.0.0', 'web',    'Search the web via Tavily API.',
   'rova_agent.tools.registry.web_search:WebSearchTool',   false, true,  ARRAY['TAVILY_API_KEY'], now()),
  ('web_fetch',      '1.0.0', 'web',    'HTTP GET a URL and return text/json/html content.',
   'rova_agent.tools.registry.web_fetch:WebFetchTool',     false, false, ARRAY[]::text[], now()),
  ('web_browse',     '1.0.0', 'web',    'Open a URL in headless Playwright.',
   'rova_agent.tools.registry.web_browse:WebBrowseTool',   false, false, ARRAY[]::text[], now()),
  ('memory_search',  '1.0.0', 'memory', 'pgvector cosine similarity search over user long-term memory.',
   'rova_agent.tools.registry.memory_search:MemorySearchTool', false, false, ARRAY[]::text[], now()),
  ('memory_write',   '1.0.0', 'memory', 'Insert a memory with embedding into user long-term memory.',
   'rova_agent.tools.registry.memory_write:MemoryWriteTool',   false, false, ARRAY[]::text[], now()),
  ('skill_recall',   '1.0.0', 'memory', 'Look up promoted skills from the skill library by intent.',
   'rova_agent.tools.registry.skill_recall:SkillRecallTool',   false, false, ARRAY[]::text[], now()),
  ('record_outcome', '1.0.0', 'hitl',   'Record a KPI delta and write an agent_observations outcome row.',
   'rova_agent.tools.registry.record_outcome:RecordOutcomeTool', false, false, ARRAY[]::text[], now()),
  ('request_skill',  '1.0.0', 'hitl',   'Request a new tool be created by the coder sub-agent.',
   'rova_agent.tools.registry.request_skill:RequestSkillTool',   false, false, ARRAY[]::text[], now()),
  ('ask_user',       '1.0.0', 'hitl',   'Pause the run and present a question to the user.',
   'rova_agent.tools.registry.ask_user:AskUserTool',       false, false, ARRAY[]::text[], now()),
  -- B6 git tools (enabled)
  ('git_branch',     '1.0.0', 'git',    'Create a new git branch in the sandboxed workspace.',
   'rova_agent.tools.git.branch:GitBranchTool',            true,  false, ARRAY[]::text[], NULL),
  ('git_commit',     '1.0.0', 'git',    'Stage and commit files in the sandboxed workspace.',
   'rova_agent.tools.git.commit:GitCommitTool',            true,  false, ARRAY[]::text[], NULL),
  ('git_push',       '1.0.0', 'git',    'Push a local branch to a remote. Refuses main/master.',
   'rova_agent.tools.git.push:GitPushTool',                true,  false, ARRAY[]::text[], NULL),
  ('gh_pr_create',   '1.0.0', 'git',    'Open a GitHub pull request from the sandboxed workspace.',
   'rova_agent.tools.git.pr_create:GhPrCreateTool',        true,  true,  ARRAY['GITHUB_TOKEN'], NULL),
  ('gh_pr_status',   '1.0.0', 'git',    'Query the state, mergeability, reviews, and CI checks of a GitHub PR.',
   'rova_agent.tools.git.pr_status:GhPrStatusTool',        true,  true,  ARRAY['GITHUB_TOKEN'], NULL),
  -- B3 web tools backed by langchain-community (enabled)
  ('duckduckgo_results_json',   '1.0.0', 'web', 'Search the web with DuckDuckGo. No API key required.',
   'langchain_community.tools:DuckDuckGoSearchResults',                    false, false, ARRAY[]::text[], NULL),
  ('tavily_search_results_json','1.0.0', 'web', 'Search the web via Tavily.',
   'langchain_community.tools.tavily_search:TavilySearchResults',          false, true,  ARRAY['TAVILY_API_KEY'], now()),
  ('requests_get',              '1.0.0', 'web', 'Fetch the text content of a URL via HTTP GET.',
   'langchain_community.tools.requests.tool:RequestsGetTool',              false, false, ARRAY[]::text[], NULL),
  ('click_element',             '1.0.0', 'web', 'Click on an element in the browser using a CSS selector.',
   'rova_agent.tools.web:_LazyPlaywrightTool',                             true,  false, ARRAY[]::text[], NULL),
  ('navigate_browser',          '1.0.0', 'web', 'Navigate the browser to a URL.',
   'rova_agent.tools.web:_LazyPlaywrightTool',                             true,  false, ARRAY[]::text[], NULL),
  ('previous_webpage',          '1.0.0', 'web', 'Navigate back to the previous webpage in browser history.',
   'rova_agent.tools.web:_LazyPlaywrightTool',                             true,  false, ARRAY[]::text[], NULL),
  ('extract_text',              '1.0.0', 'web', 'Extract all text content from the current webpage.',
   'rova_agent.tools.web:_LazyPlaywrightTool',                             true,  false, ARRAY[]::text[], NULL),
  ('extract_hyperlinks',        '1.0.0', 'web', 'Extract all hyperlinks (href + text) from the current webpage.',
   'rova_agent.tools.web:_LazyPlaywrightTool',                             true,  false, ARRAY[]::text[], NULL),
  ('get_elements',              '1.0.0', 'web', 'Get elements from the current webpage matching a CSS selector.',
   'rova_agent.tools.web:_LazyPlaywrightTool',                             true,  false, ARRAY[]::text[], NULL),
  ('current_webpage',           '1.0.0', 'web', 'Return the URL of the current webpage in the browser.',
   'rova_agent.tools.web:_LazyPlaywrightTool',                             true,  false, ARRAY[]::text[], NULL),
  -- Fleet CAREER
  ('portals_scan',        '1.0.0', 'career-portals',     'Scan enabled company portals for fresh job postings.',
   'rova_agent.tools.registry.portals_scan',        true, false, NULL, NULL),
  ('pdf_render',          '1.0.0', 'career-pdf',         'Render a tailored resume or cover letter to PDF.',
   'rova_agent.tools.registry.pdf_render',          true, false, NULL, NULL),
  ('star_story',          '1.0.0', 'career-stories',     'Draft or retrieve a STAR-format behavioural story.',
   'rova_agent.tools.registry.star_story',          true, false, NULL, NULL),
  ('negotiation_script',  '1.0.0', 'career-negotiation', 'Generate a salary / equity negotiation script.',
   'rova_agent.tools.registry.negotiation_script',  true, false, NULL, NULL),
  -- Fleet CREATOR
  ('post_compose',        '1.0.0', 'creator-compose',    'Compose per-platform post drafts.',
   'rova_agent.tools.registry.post_compose',        true, false, NULL, NULL),
  ('brand_voice_match',   '1.0.0', 'creator-voice',      'Score how well a draft matches the user''s brand voice.',
   'rova_agent.tools.registry.brand_voice_match',   true, false, NULL, NULL),
  ('swipe_match',         '1.0.0', 'creator-swipe',      'Search the user''s swipe-file for similar posts.',
   'rova_agent.tools.registry.swipe_match',         true, false, NULL, NULL),
  ('collab_pitch',        '1.0.0', 'creator-collab',     'Draft an outbound brand-collab pitch.',
   'rova_agent.tools.registry.collab_pitch',        true, false, NULL, NULL),
  ('post_publish',        '1.0.0', 'creator-publish',    'Publish or schedule a post to the requested platform.',
   'rova_agent.tools.registry.post_publish',        true, false, NULL, NULL)
ON CONFLICT (name) DO NOTHING;

-- ── platform_constraints seeds (real public values, see migration 037) ─────
INSERT INTO public.platform_constraints
  (platform,    caption_max, hashtag_max, media_aspect_ratios,                media_max_size_mb, rate_limit_per_day)
VALUES
  ('linkedin',  3000,        30,          ARRAY['1.91:1','1:1','4:5'],        200,               25),
  ('x',         280,         10,          ARRAY['16:9','1:1','4:5'],          512,               300),
  ('instagram', 2200,        30,          ARRAY['1:1','4:5','1.91:1','9:16'], 100,               25),
  ('tiktok',    2200,         8,          ARRAY['9:16','1:1'],                287,               10),
  ('threads',   500,          0,          ARRAY['1:1','4:5','1.91:1'],        100,               25),
  ('youtube',   5000,        15,          ARRAY['16:9','9:16'],               256000,             6),
  ('bluesky',   300,          5,          ARRAY['1:1','16:9'],                100,               300),
  ('reddit',    40000,        0,          ARRAY['1:1','16:9'],                100,               25)
ON CONFLICT (platform) DO UPDATE SET
  caption_max         = EXCLUDED.caption_max,
  hashtag_max         = EXCLUDED.hashtag_max,
  media_aspect_ratios = EXCLUDED.media_aspect_ratios,
  media_max_size_mb   = EXCLUDED.media_max_size_mb,
  rate_limit_per_day  = EXCLUDED.rate_limit_per_day;

-- ── companies seed (verbatim from career-ops portals.example.yml, migration 036) ─
INSERT INTO public.companies (name, archetype, greenhouse_token, lever_slug, career_url, notes) VALUES
  ('Anthropic',         'ai-lab',     'anthropic',         NULL,            'https://job-boards.greenhouse.io/anthropic',          'Frontier LLM lab'),
  ('OpenAI',            'ai-lab',     NULL,                NULL,            'https://openai.com/careers',                          'Bespoke careers portal'),
  ('PolyAI',            'voice-ai',   'polyai',            NULL,            'https://job-boards.eu.greenhouse.io/polyai',          'UK enterprise voice AI'),
  ('Parloa',            'voice-ai',   'parloa',            NULL,            'https://job-boards.eu.greenhouse.io/parloa',          'Berlin EMEA voice AI'),
  ('Intercom',          'cx-ai',      'intercom',          NULL,            'https://job-boards.greenhouse.io/intercom',           'Dublin EMEA, Fin AI agent'),
  ('Hume AI',           'voice-ai',   'humeai',            NULL,            'https://job-boards.greenhouse.io/humeai',             'NYC empathic voice AI'),
  ('ElevenLabs',        'voice-ai',   NULL,                NULL,            'https://jobs.ashbyhq.com/elevenlabs',                 'Ashby — TTS leader'),
  ('Deepgram',          'voice-ai',   NULL,                NULL,            'https://jobs.ashbyhq.com/deepgram',                   'Ashby — STT/TTS APIs'),
  ('Vapi',              'voice-ai',   NULL,                NULL,            'https://jobs.ashbyhq.com/vapi',                       'Ashby — voice AI infra'),
  ('Bland AI',          'voice-ai',   NULL,                NULL,            'https://jobs.ashbyhq.com/bland',                      'Ashby — voice phone agents'),
  ('Retool',            'ai-platform', NULL,               NULL,            'https://retool.com/careers',                          'Bespoke careers portal'),
  ('Airtable',          'ai-platform', 'airtable',         NULL,            'https://job-boards.greenhouse.io/airtable',           'No-code + AI'),
  ('Vercel',            'ai-platform', 'vercel',           NULL,            'https://job-boards.greenhouse.io/vercel',             'AI SDK, v0.dev'),
  ('Temporal',          'infra',       'temporal',         NULL,            'https://job-boards.greenhouse.io/temporal',           'Workflow orchestration'),
  ('Arize AI',          'llmops',      'arizeai',          NULL,            'https://job-boards.greenhouse.io/arizeai',            'AI observability'),
  ('RunPod',            'infra',       'runpod',           NULL,            'https://job-boards.greenhouse.io/runpod',             'GPU cloud'),
  ('Glean',             'enterprise-ai','gleanwork',       NULL,            'https://job-boards.greenhouse.io/gleanwork',          'Enterprise AI search'),
  ('Ada',               'cx-ai',       'ada',              NULL,            'https://job-boards.greenhouse.io/ada',                'Toronto CX agents'),
  ('Sierra',            'cx-ai',       NULL,               NULL,            'https://jobs.ashbyhq.com/sierra',                     'Bret Taylor CX agents'),
  ('Decagon',           'cx-ai',       NULL,               NULL,            'https://jobs.ashbyhq.com/decagon',                    'AI customer support'),
  ('Talkdesk',          'cx-ai',       NULL,               NULL,            'https://www.talkdesk.com/careers',                    'Lisbon contact center AI'),
  ('Twilio',            'comms',       NULL,               NULL,            'https://www.twilio.com/en-us/company/jobs',           'Voice/messaging infra'),
  ('Dialpad',           'voice-ai',    NULL,               NULL,            'https://www.dialpad.com/careers',                     'Voice AI for business'),
  ('Gong',              'cx-ai',       NULL,               NULL,            'https://www.gong.io/careers',                         'Revenue intelligence'),
  ('Genesys',           'cx-ai',       NULL,               NULL,            'https://www.genesys.com/careers',                     'Contact center cloud'),
  ('Salesforce',        'enterprise-ai', NULL,             NULL,            'https://careers.salesforce.com',                      'Agentforce platform'),
  ('Langfuse',          'llmops',      NULL,               NULL,            'https://langfuse.com/careers',                        'Berlin observability'),
  ('Lindy',             'agent-platform', NULL,            NULL,            'https://jobs.ashbyhq.com/lindy',                      'Agent management'),
  ('Cognigy',           'voice-ai',    NULL,               NULL,            'https://careers.cognigy.com',                         'Dusseldorf conversational AI'),
  ('Speechmatics',      'voice-ai',    'speechmatics',     NULL,            'https://job-boards.greenhouse.io/speechmatics',       'Cambridge UK speech'),
  ('n8n',               'automation',  NULL,               NULL,            'https://jobs.ashbyhq.com/n8n',                        'Berlin workflow automation'),
  ('Zapier',            'automation',  NULL,               NULL,            'https://jobs.ashbyhq.com/zapier',                     'Remote-first automation'),
  ('Make.com',          'automation',  NULL,               NULL,            'https://www.make.com/en/careers',                     'Celonis-owned automation'),
  ('Boomi',             'automation',  'boomilp',          NULL,            'https://job-boards.greenhouse.io/boomilp',            'Integration platform'),
  ('Cohere',            'ai-lab',      NULL,               NULL,            'https://jobs.ashbyhq.com/cohere',                     'Toronto AI/LLM provider'),
  ('LangChain',         'ai-platform', NULL,               NULL,            'https://jobs.ashbyhq.com/langchain',                  'LangChain/LangSmith'),
  ('Pinecone',          'infra',       NULL,               NULL,            'https://jobs.ashbyhq.com/pinecone',                   'Vector database'),
  ('Mistral AI',        'ai-lab',      NULL,               'mistral',       'https://jobs.lever.co/mistral',                       'Paris European AI lab'),
  ('Weights & Biases',  'llmops',      NULL,               'wandb',         'https://jobs.lever.co/wandb',                         'MLOps platform'),
  ('Palantir',          'enterprise-ai', NULL,             'palantir',      'https://jobs.lever.co/palantir',                      'FDE roles US/London'),
  ('Later',             'creator',     'later',            NULL,            'https://job-boards.greenhouse.io/later',              'Vancouver social'),
  ('Safari AI',         'cv-ai',       'safariai',         NULL,            'https://job-boards.greenhouse.io/safariai',           'Miami / Vancouver CV'),
  ('Hootsuite',         'creator',     'hootsuite',        NULL,            'https://job-boards.greenhouse.io/hootsuite',          'Vancouver social'),
  ('Klue',              'enterprise-ai', NULL,             NULL,            'https://jobs.ashbyhq.com/klue',                       'Vancouver competitive intel'),
  ('Sanctuary AI',      'robotics',    NULL,               'sanctuary',     'https://jobs.lever.co/sanctuary',                     'Vancouver humanoid robotics'),
  ('Factorial',         'fintech',     'factorial',        NULL,            'https://job-boards.greenhouse.io/factorial',          'Barcelona HR SaaS'),
  ('Attio',             'enterprise-ai', NULL,             NULL,            'https://jobs.ashbyhq.com/attio',                      'Remote EU AI-native CRM'),
  ('Tinybird',          'infra',       NULL,               NULL,            'https://jobs.ashbyhq.com/tinybird',                   'Real-time data platform'),
  ('Clarity AI',        'fintech',     NULL,               'clarity-ai',    'https://jobs.lever.co/clarity-ai',                    'Madrid sustainability AI'),
  ('Travelperk',        'consumer',    NULL,               NULL,            'https://jobs.ashbyhq.com/travelperk',                 'Barcelona travel'),
  ('Aleph Alpha',       'ai-lab',      NULL,               NULL,            'https://jobs.ashbyhq.com/AlephAlpha',                 'Heidelberg sovereign LLM'),
  ('DeepL',             'ai-lab',      NULL,               NULL,            'https://jobs.ashbyhq.com/DeepL',                      'Cologne translation AI'),
  ('Black Forest Labs', 'ai-lab',      'blackforestlabs',  NULL,            'https://job-boards.greenhouse.io/blackforestlabs',    'FLUX image models'),
  ('Helsing',           'defence-ai',  'helsing',          NULL,            'https://job-boards.greenhouse.io/helsing',            'Munich defence AI'),
  ('Celonis',           'enterprise-ai', 'celonis',        NULL,            'https://job-boards.greenhouse.io/celonis',            'Munich process intelligence'),
  ('Contentful',        'cms',         'contentful',       NULL,            'https://job-boards.greenhouse.io/contentful',         'Berlin headless CMS'),
  ('GetYourGuide',      'consumer',    'getyourguide',     NULL,            'https://job-boards.greenhouse.io/getyourguide',       'Berlin travel marketplace'),
  ('HelloFresh',        'consumer',    'hellofresh',       NULL,            'https://job-boards.greenhouse.io/hellofresh',         'Berlin meal kit'),
  ('N26',               'fintech',     'n26',              NULL,            'https://job-boards.greenhouse.io/n26',                'Berlin neobank'),
  ('Trade Republic',    'fintech',     'traderepublicbank',NULL,            'https://job-boards.greenhouse.io/traderepublicbank',  'Berlin neobroker'),
  ('SumUp',             'fintech',     'sumup',            NULL,            'https://job-boards.greenhouse.io/sumup',              'Berlin payments'),
  ('Qonto',             'fintech',     NULL,               'qonto',         'https://jobs.lever.co/qonto',                         'Paris SMB neobank'),
  ('Forto',             'logistics',   NULL,               'forto',         'https://jobs.lever.co/forto',                         'Berlin freight'),
  ('Lakera',            'ai-security', NULL,               NULL,            'https://jobs.ashbyhq.com/lakera.ai',                  'Zurich AI guardrails'),
  ('Scandit',           'cv-ai',       'scandit',          NULL,            'https://job-boards.greenhouse.io/scandit',            'Zurich computer vision'),
  ('Hugging Face',      'ai-lab',      NULL,               NULL,            'https://apply.workable.com/huggingface/',             'Paris/NYC ML hub'),
  ('Photoroom',         'ai-creator',  NULL,               NULL,            'https://jobs.ashbyhq.com/photoroom',                  'Paris AI photo editor'),
  ('Pigment',           'fintech',     NULL,               'pigment',       'https://jobs.lever.co/pigment',                       'Paris FP&A AI'),
  ('Wayve',             'robotics',    'wayve',            NULL,            'https://job-boards.greenhouse.io/wayve',              'London self-driving'),
  ('Isomorphic Labs',   'ai-lab',      'isomorphiclabs',   NULL,            'https://job-boards.greenhouse.io/isomorphiclabs',     'London drug discovery'),
  ('PhysicsX',          'ai-lab',      'physicsx',         NULL,            'https://job-boards.greenhouse.io/physicsx',           'London physics ML'),
  ('Stability AI',      'ai-lab',      'stabilityai',      NULL,            'https://job-boards.greenhouse.io/stabilityai',        'London/SF gen AI'),
  ('Synthesia',         'ai-creator',  NULL,               NULL,            'https://jobs.ashbyhq.com/synthesia',                  'London AI video'),
  ('Faculty',           'enterprise-ai', NULL,             NULL,            'https://jobs.ashbyhq.com/faculty',                    'London applied AI'),
  ('Causaly',           'biomed',      NULL,               NULL,            'https://jobs.ashbyhq.com/causaly',                    'London biomed knowledge'),
  ('Lovable',           'ai-platform', NULL,               NULL,            'https://jobs.ashbyhq.com/lovable',                    'Stockholm text-to-app'),
  ('Legora',            'legal-ai',    NULL,               NULL,            'https://jobs.ashbyhq.com/legora',                     'Stockholm legal AI'),
  ('Spotify',           'consumer',    NULL,               'spotify',       'https://jobs.lever.co/spotify',                       'Stockholm audio platform'),
  ('Vinted',            'consumer',    NULL,               'vinted',        'https://jobs.lever.co/vinted',                        'Vilnius marketplace'),
  ('Amplemarket',       'gtm-ai',      'amplemarket',      NULL,            'https://job-boards.greenhouse.io/amplemarket',        'Lisbon AI sales'),
  ('Perplexity',        'ai-lab',      NULL,               NULL,            'https://jobs.ashbyhq.com/perplexity',                 'AI-native search'),
  ('Clay Labs',         'gtm-ai',      NULL,               NULL,            'https://jobs.ashbyhq.com/claylabs',                   'AI GTM/automation'),
  ('Runway',            'ai-creator',  'runwayml',         NULL,            'https://job-boards.greenhouse.io/runwayml',           'Generative AI video'),
  ('Hightouch',         'data-platform', 'hightouch',      NULL,            'https://job-boards.greenhouse.io/hightouch',          'Data activation'),
  ('WorkOS',            'devtools',    NULL,               NULL,            'https://jobs.ashbyhq.com/workos',                     'Enterprise auth APIs'),
  ('Supabase',          'devtools',    NULL,               NULL,            'https://jobs.ashbyhq.com/supabase',                   'Postgres + Auth + Storage'),
  ('Resend',            'devtools',    NULL,               NULL,            'https://jobs.ashbyhq.com/resend',                     'Email API'),
  ('Clerk',             'devtools',    NULL,               NULL,            'https://jobs.ashbyhq.com/clerk',                      'Auth platform'),
  ('Inngest',           'devtools',    NULL,               NULL,            'https://jobs.ashbyhq.com/inngest',                    'Durable workflow engine'),
  ('PlanetScale',       'devtools',    'planetscale',      NULL,            'https://job-boards.greenhouse.io/planetscale',        'Serverless MySQL')
ON CONFLICT (name) DO NOTHING;

-- ── Storage bucket (best-effort; ignored if storage schema absent) ─────────
DO $$ BEGIN
  INSERT INTO storage.buckets (id, name, public)
  VALUES ('resumes', 'resumes', false)
  ON CONFLICT (id) DO NOTHING;
EXCEPTION WHEN undefined_table THEN NULL;
WHEN others THEN NULL;
END $$;

-- ── Dev profile bootstrap (skipped where auth.users FK rejects) ────────────
DO $$ BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    '00000000-0000-0000-0000-000000000001'::uuid,
    'dev@rova.local',
    'Rova Dev User'
  )
  ON CONFLICT (id) DO NOTHING;
EXCEPTION WHEN foreign_key_violation THEN NULL;
WHEN others THEN NULL;
END $$;

-- =============================================================================
-- End baseline migration
-- =============================================================================
