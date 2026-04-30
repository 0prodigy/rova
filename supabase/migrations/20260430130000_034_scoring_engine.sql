-- =============================================================================
-- Migration 034 — 10-dimension scoring engine + operator_alerts
-- Wave: P1.5 (CORE)
-- Depends on: 001_baseline_schema.sql (profiles), 005_agent_runs.sql
-- =============================================================================
-- Tables created:
--   public.score_runs        — one row per (user, product, subject, rubric)
--   public.score_dimensions  — N rows per score_run (10 by default)
--   public.operator_alerts   — surfaced by the integrity_cron + cost anomaly hooks
--
-- Generic on subject_type so a single rubric pipeline serves both products:
--   product='career'  : subject_type='job', subject_id=job_match.id
--   product='creator' : subject_type='post' | 'collab' | 'pitch'
--
-- The rubric_version is a semver string ('career_v1', 'creator_v1', 'career_v1.1')
-- — UI surfaces let users compare scores across rubric revisions.
-- =============================================================================

-- ── Table: score_runs ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.score_runs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  product         text NOT NULL CHECK (product IN ('career', 'creator')),
  subject_type    text NOT NULL,           -- 'job' | 'post' | 'collab' | 'pitch' | etc.
  subject_id      uuid NOT NULL,
  overall_score   numeric(4,2)
                    CHECK (overall_score IS NULL OR (overall_score >= 0 AND overall_score <= 5)),
  overall_grade   text CHECK (overall_grade IN ('A','B','C','D','F')),
  rubric_version  text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT score_runs_unique
    UNIQUE (user_id, product, subject_type, subject_id, rubric_version)
);

COMMENT ON TABLE public.score_runs IS
  'One scoring outcome per (user, product, subject, rubric_version). '
  'overall_score is the weighted sum on a 0–5 scale.';

CREATE INDEX IF NOT EXISTS idx_score_runs_user_product
  ON public.score_runs(user_id, product, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_score_runs_subject
  ON public.score_runs(subject_type, subject_id);

-- ── Table: score_dimensions ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.score_dimensions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  score_run_id    uuid NOT NULL REFERENCES public.score_runs(id) ON DELETE CASCADE,
  dimension       text NOT NULL,           -- e.g. 'role_match'
  weight          numeric(3,2) NOT NULL
                    CHECK (weight >= 0 AND weight <= 1),
  raw_score       numeric(4,2) NOT NULL
                    CHECK (raw_score >= 0 AND raw_score <= 5),
  weighted_score  numeric(5,2) NOT NULL
                    CHECK (weighted_score >= 0 AND weighted_score <= 5),
  rationale       text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.score_dimensions IS
  'Per-dimension breakdown for a score_run. weighted_score = raw_score * weight.';

CREATE INDEX IF NOT EXISTS idx_score_dimensions_run
  ON public.score_dimensions(score_run_id);
CREATE INDEX IF NOT EXISTS idx_score_dimensions_dim
  ON public.score_dimensions(dimension);

-- ── Table: operator_alerts ───────────────────────────────────────────────────
-- Surfaced by integrity_cron (hourly), cost-anomaly hooks, and retry-exhausted
-- paths. Read by the operator UI. RLS restricts to the alert's user.
CREATE TABLE IF NOT EXISTS public.operator_alerts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  product       text NOT NULL CHECK (product IN ('career', 'creator', 'platform')),
  alert_kind    text NOT NULL,
    -- 'integrity_followup' | 'integrity_missing_field' | 'integrity_dedup'
    -- 'cost_anomaly' | 'retry_exhausted' | 'auth_expired' | etc.
  severity      text NOT NULL DEFAULT 'info'
                  CHECK (severity IN ('info', 'warn', 'error')),
  subject_table text,                       -- 'application_tracker' | 'scheduled_posts' | ...
  subject_id    uuid,
  message       text NOT NULL,
  details       jsonb NOT NULL DEFAULT '{}',
  resolved_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT operator_alerts_dedupe
    UNIQUE (user_id, alert_kind, subject_table, subject_id)
);

COMMENT ON TABLE public.operator_alerts IS
  'Non-fatal incidents surfaced to the operator UI. The (user_id, alert_kind, '
  'subject_table, subject_id) unique index prevents re-emit when the cron sees '
  'the same condition repeatedly.';

CREATE INDEX IF NOT EXISTS idx_operator_alerts_user_open
  ON public.operator_alerts(user_id, created_at DESC)
  WHERE resolved_at IS NULL;

-- ── RLS ──────────────────────────────────────────────────────────────────────
ALTER TABLE public.score_runs        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.score_dimensions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operator_alerts   ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "score_runs_owner" ON public.score_runs
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- score_dimensions inherits ownership via score_run_id FK.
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

GRANT ALL ON public.score_runs        TO service_role;
GRANT ALL ON public.score_dimensions  TO service_role;
GRANT ALL ON public.operator_alerts   TO service_role;

-- =============================================================================
-- End migration 034
-- =============================================================================
