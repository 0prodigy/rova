-- =============================================================================
-- Migration 010 — guardrail_events
-- Depends on: 005_agent_runs.sql, 008_approval_queue.sql
-- Every guardrail check (toxicity, brand-safety, rate-limit, budget, policy)
-- logged here. Written before the action executes.
-- =============================================================================
-- ROLLBACK:
--   DROP TABLE IF EXISTS public.guardrail_events CASCADE;
--   DROP TYPE IF EXISTS guardrail_category;
-- =============================================================================

-- ── Enum: guardrail categories ────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE guardrail_category AS ENUM (
    'toxicity',      -- content toxicity classifier blocked/flagged
    'brand_safety',  -- brand voice deviation
    'rate_limit',    -- platform / vendor rate limit hit
    'budget',        -- USD cost budget exceeded
    'policy'         -- internal policy check (e.g. paid Zernio endpoint detected)
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Table: guardrail_events ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.guardrail_events (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES public.profiles(id)    ON DELETE CASCADE,
  run_id          uuid          REFERENCES public.agent_runs(id)  ON DELETE SET NULL,
  step_id         uuid          REFERENCES public.agent_steps(id) ON DELETE SET NULL,
  -- Which queue item triggered this, if applicable
  queue_item_id   uuid          REFERENCES public.approval_queue(id) ON DELETE SET NULL,
  category        guardrail_category NOT NULL,
  -- 'pass' | 'warn' | 'block'
  severity        text NOT NULL DEFAULT 'block'
    CHECK (severity IN ('pass', 'warn', 'block')),
  -- Tool / action that triggered the check
  tool_name       text,
  platform        text,
  -- Input content that was checked (truncated to 2000 chars)
  input_snippet   text CHECK (char_length(input_snippet) <= 2000),
  -- Classifier score or budget amount that triggered the gate
  score           numeric(6,4),
  threshold       numeric(6,4),
  -- Full detail for debugging
  detail          jsonb NOT NULL DEFAULT '{}',
  -- Was the action blocked (true) or only warned (false)?
  blocked         boolean NOT NULL DEFAULT true,
  occurred_at     timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.guardrail_events IS
  'Immutable log of every guardrail check. Severity=block means action was '
  'prevented; severity=warn means action proceeded with a logged warning.';

CREATE INDEX IF NOT EXISTS idx_guardrail_user_id   ON public.guardrail_events(user_id);
CREATE INDEX IF NOT EXISTS idx_guardrail_run_id    ON public.guardrail_events(run_id);
CREATE INDEX IF NOT EXISTS idx_guardrail_category  ON public.guardrail_events(category);
CREATE INDEX IF NOT EXISTS idx_guardrail_severity  ON public.guardrail_events(severity) WHERE severity IN ('warn','block');
CREATE INDEX IF NOT EXISTS idx_guardrail_occurred  ON public.guardrail_events(occurred_at DESC);

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE public.guardrail_events ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "guardrail_events_user_isolation"
    ON public.guardrail_events FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
