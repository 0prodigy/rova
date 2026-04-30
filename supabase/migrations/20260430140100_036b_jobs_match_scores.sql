-- =============================================================================
-- Migration 036b — jobs + match_scores (FLEET CAREER)
-- Wave: P1.5
-- Depends on: 033_jobright_tables.sql (user_resumes, profiles)
--             036_career_portals_seed.sql (companies)
--             034_scoring_engine.sql (score_runs, but FK is intentionally LOOSE)
-- =============================================================================
-- Closes the audit gap: the API routes at /api/jobright/matches[+/[id]] and
-- /api/jobright/digest were *reading* from `jobs` and `match_scores`, but the
-- tables had never been defined. Every read returned the EMPTY_RESPONSE and the
-- match feed was hollow. This migration makes the tables real.
--
-- `score_run_id` is a plain uuid (no FK). The 10-dimension breakdown lives in
-- score_runs/score_dimensions (see 034_scoring_engine.sql) and is referenced
-- by id; we deliberately do not enforce the FK so a match_score row can land
-- before its score_run is persisted (the scoring engine is async). Operator
-- alerts surface dangling pointers via the integrity_cron.
-- =============================================================================

-- ── Table: jobs ──────────────────────────────────────────────────────────────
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

CREATE INDEX IF NOT EXISTS idx_jobs_source_id     ON public.jobs(source, source_id);
CREATE INDEX IF NOT EXISTS idx_jobs_company       ON public.jobs(company);
CREATE INDEX IF NOT EXISTS idx_jobs_company_id    ON public.jobs(company_id);
CREATE INDEX IF NOT EXISTS idx_jobs_archetype     ON public.jobs(archetype);
CREATE INDEX IF NOT EXISTS idx_jobs_posted_at     ON public.jobs(posted_at DESC);

ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;

-- jobs is a global pool (the matcher pipeline writes them once, every user
-- reads the same set). Read = anyone authenticated; write = service_role.
DO $$ BEGIN
  CREATE POLICY "jobs_read_all" ON public.jobs FOR SELECT USING (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

GRANT SELECT ON public.jobs TO authenticated, anon;
GRANT ALL    ON public.jobs TO service_role;

-- ── Table: match_scores ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.match_scores (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  resume_id     uuid NOT NULL REFERENCES public.user_resumes(id) ON DELETE CASCADE,
  job_id        uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  score         numeric(5,2) NOT NULL CHECK (score >= 0 AND score <= 100),
  -- Pointer to the 10-dim breakdown (score_runs from migration 034). Plain
  -- uuid, intentional: see header comment.
  score_run_id  uuid,
  computed_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT match_scores_unique UNIQUE (user_id, resume_id, job_id)
);

CREATE INDEX IF NOT EXISTS idx_match_scores_user_score
  ON public.match_scores(user_id, score DESC);
CREATE INDEX IF NOT EXISTS idx_match_scores_job
  ON public.match_scores(job_id);
CREATE INDEX IF NOT EXISTS idx_match_scores_resume
  ON public.match_scores(resume_id);

ALTER TABLE public.match_scores ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "match_scores_owner" ON public.match_scores
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

GRANT ALL ON public.match_scores TO service_role;

-- =============================================================================
-- End migration 036b
-- =============================================================================
