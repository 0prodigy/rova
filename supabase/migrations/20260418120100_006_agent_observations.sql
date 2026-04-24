-- =============================================================================
-- Migration 006 — agent_observations
-- Depends on: 005_agent_runs.sql
-- ADR-009: Thought / Action / Outcome triples, written in the same DB
--          transaction as the external side-effect.
-- =============================================================================
-- ROLLBACK:
--   DROP TABLE IF EXISTS public.agent_observations CASCADE;
-- =============================================================================

-- ── Table: agent_observations ─────────────────────────────────────────────────
-- Each row captures a complete thought → action → outcome triple for one
-- tool-call node. Written atomically with the side-effect (CTE or explicit txn).
CREATE TABLE IF NOT EXISTS public.agent_observations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id           uuid NOT NULL REFERENCES public.agent_runs(id)  ON DELETE CASCADE,
  step_id          uuid          REFERENCES public.agent_steps(id) ON DELETE SET NULL,
  user_id          uuid NOT NULL REFERENCES public.profiles(id)    ON DELETE CASCADE,
  -- Monotonic position within the run
  tick             integer NOT NULL,
  node_id          text NOT NULL,
  -- ADR-009: one sentence, bounded to 200 chars by prompt
  thought          text NOT NULL CHECK (char_length(thought) <= 200),
  -- { tool: string, args: object }
  action           jsonb NOT NULL DEFAULT '{}',
  -- { ok: bool, result: object | null, error: object | null }
  outcome          jsonb NOT NULL DEFAULT '{}',
  -- Observability correlation ids
  otel_trace_id    text,
  langfuse_trace_id text,
  -- Cost + tokens for this single node
  cost_usd         numeric(10,4) NOT NULL DEFAULT 0,
  tokens           integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agent_observations_tick_non_negative CHECK (tick >= 0)
);

COMMENT ON TABLE public.agent_observations IS
  'Thought / Action / Outcome triples per ADR-009. One row per tool call node. '
  'Written in the same transaction as the external side-effect.';

-- Full-text search on thought (for reflection / learning nodes)
CREATE INDEX IF NOT EXISTS idx_agent_obs_thought_fts
  ON public.agent_observations USING GIN (to_tsvector('english', thought));

CREATE INDEX IF NOT EXISTS idx_agent_obs_run_id    ON public.agent_observations(run_id);
CREATE INDEX IF NOT EXISTS idx_agent_obs_user_id   ON public.agent_observations(user_id);
CREATE INDEX IF NOT EXISTS idx_agent_obs_tick      ON public.agent_observations(run_id, tick);
CREATE INDEX IF NOT EXISTS idx_agent_obs_node_id   ON public.agent_observations(node_id);
CREATE INDEX IF NOT EXISTS idx_agent_obs_created   ON public.agent_observations(created_at DESC);

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE public.agent_observations ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "agent_observations_user_isolation"
    ON public.agent_observations FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Retention note ─────────────────────────────────────────────────────────--
-- agent_observations retained 180 days. Purge via pg_cron (installed in 009)
-- or Inngest cron job `rova/observations.prune`.
-- Example pg_cron schedule (uncomment after pg_cron is enabled):
-- SELECT cron.schedule(
--   'prune-agent-observations',
--   '0 3 * * *',
--   $$DELETE FROM public.agent_observations WHERE created_at < now() - INTERVAL '180 days'$$
-- );
