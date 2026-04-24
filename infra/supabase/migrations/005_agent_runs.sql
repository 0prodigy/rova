-- =============================================================================
-- Migration 005 — agent_runs + agent_steps
-- Depends on: schema.sql (base), 001–004 migrations
-- =============================================================================
-- ROLLBACK (run in reverse to undo):
--   DROP TABLE IF EXISTS public.agent_steps CASCADE;
--   DROP TABLE IF EXISTS public.agent_runs CASCADE;
--   DROP TYPE IF EXISTS agent_run_status;
--   DROP TYPE IF EXISTS agent_goal_type;
-- =============================================================================

-- ── Enum: goal types (v1: F-07 and F-08) ────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE agent_goal_type AS ENUM (
    'f07_linkedin_interview',
    'f08_instagram_collab'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Enum: run lifecycle states ───────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE agent_run_status AS ENUM (
    'running',
    'waiting_approval',
    'paused',
    'complete',
    'error',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Table: agent_runs ────────────────────────────────────────────────────────
-- One row per logical agent execution (= Inngest function invocation + Agno session).
CREATE TABLE IF NOT EXISTS public.agent_runs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  goal_id          uuid REFERENCES public.goals(id) ON DELETE SET NULL,
  goal_type        agent_goal_type NOT NULL,
  status           agent_run_status NOT NULL DEFAULT 'running',
  -- Agno session_id == run_id for session rehydration
  agno_session_id  text UNIQUE,
  -- Inngest trace / correlation ids
  inngest_run_id   text,
  -- Langfuse trace for LLM observability
  langfuse_trace_id text,
  -- OTel span for distributed tracing
  otel_trace_id    text,
  -- Summary state blob (arbitrary, agent-authored JSON)
  state            jsonb NOT NULL DEFAULT '{}',
  -- Tick counter: incremented each Inngest step
  tick             integer NOT NULL DEFAULT 0,
  -- Cost accumulator (USD)
  total_cost_usd   numeric(10,4) NOT NULL DEFAULT 0,
  -- Token accumulator
  total_tokens     integer NOT NULL DEFAULT 0,
  started_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  finished_at      timestamptz,
  error_message    text,
  CONSTRAINT agent_runs_tick_non_negative CHECK (tick >= 0)
);

COMMENT ON TABLE public.agent_runs IS
  'One row per durable agent execution. Keyed by run_id = Agno session_id. '
  'Durability driven by Inngest; Agno rehydrates session state from agno_sessions schema.';

CREATE INDEX IF NOT EXISTS idx_agent_runs_user         ON public.agent_runs(user_id);
CREATE INDEX IF NOT EXISTS idx_agent_runs_status       ON public.agent_runs(status);
CREATE INDEX IF NOT EXISTS idx_agent_runs_goal_type    ON public.agent_runs(goal_type);
CREATE INDEX IF NOT EXISTS idx_agent_runs_updated_at   ON public.agent_runs(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_runs_agno_session ON public.agent_runs(agno_session_id);

-- ── Table: agent_steps ────────────────────────────────────────────────────────
-- One row per Inngest step within a run (fine-grained checkpoint).
CREATE TABLE IF NOT EXISTS public.agent_steps (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id      uuid NOT NULL REFERENCES public.agent_runs(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- Monotonically increasing within a run
  tick        integer NOT NULL,
  -- Node / step name (e.g. 'discover', 'draft', 'guardrail', 'enqueue')
  node_id     text NOT NULL,
  -- Agno agent / team name executing this step
  agent_name  text,
  -- Inngest step ID for idempotency
  inngest_step_id text,
  -- Input snapshot (arguments passed to the node)
  input       jsonb,
  -- Output snapshot
  output      jsonb,
  -- 'ok' | 'error' | 'skipped'
  outcome     text NOT NULL DEFAULT 'ok'
    CHECK (outcome IN ('ok', 'error', 'skipped')),
  cost_usd    numeric(10,4) NOT NULL DEFAULT 0,
  tokens      integer NOT NULL DEFAULT 0,
  duration_ms integer,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  error_text  text,
  CONSTRAINT agent_steps_tick_non_negative CHECK (tick >= 0),
  CONSTRAINT agent_steps_unique_run_tick UNIQUE (run_id, tick)
);

COMMENT ON TABLE public.agent_steps IS
  'Fine-grained step log within a run. One row per Inngest step / Agno agent.run() call.';

CREATE INDEX IF NOT EXISTS idx_agent_steps_run_id   ON public.agent_steps(run_id);
CREATE INDEX IF NOT EXISTS idx_agent_steps_user_id  ON public.agent_steps(user_id);
CREATE INDEX IF NOT EXISTS idx_agent_steps_node_id  ON public.agent_steps(node_id);

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE public.agent_runs  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_steps ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "agent_runs_user_isolation"
    ON public.agent_runs FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "agent_steps_user_isolation"
    ON public.agent_steps FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
