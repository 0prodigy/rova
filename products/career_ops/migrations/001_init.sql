-- products/career-ops — migration 001_init
-- Creates the ext_career_ops schema + per-product tables.
-- Slice 1c: backing storage for the resume_parse / find_jobs / score_match
-- / tailor_resume / ats_score skills.
--
-- RLS pattern mirrored from public.profiles (Slice 0/1 single-tenant): each
-- row carries user_id; policies reject non-matching auth.uid() under RLS.
-- Service-role inserts bypass RLS — runtime path uses the service-role
-- client.

CREATE SCHEMA IF NOT EXISTS ext_career_ops;

-- ── resumes ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ext_career_ops.resumes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL,
  pdf_blob_path   text NOT NULL,                  -- system.blobs key (career-ops/resumes/<id>.pdf)
  parsed_json     jsonb NOT NULL DEFAULT '{}',    -- ResumeProfile shape
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_resumes_user_created
  ON ext_career_ops.resumes(user_id, created_at DESC);

-- ── runs ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ext_career_ops.runs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL,
  resume_id       uuid REFERENCES ext_career_ops.resumes(id) ON DELETE SET NULL,
  agent_run_id    uuid,                            -- public.agent_runs.id (loose ref; observations + memory)
  goal_text       text NOT NULL,
  status          text NOT NULL DEFAULT 'running',  -- running | done | failed
  created_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz
);
CREATE INDEX IF NOT EXISTS idx_runs_user_created
  ON ext_career_ops.runs(user_id, created_at DESC);

-- ── jobs ───────────────────────────────────────────────────────────────
-- One row per (source_slug, external_id). Multiple runs may reuse the
-- same job (uniqueness is on the source's id, not on the run).
CREATE TABLE IF NOT EXISTS ext_career_ops.jobs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id           uuid NOT NULL REFERENCES ext_career_ops.runs(id) ON DELETE CASCADE,
  source_slug      text NOT NULL,
  external_id      text NOT NULL,
  title            text NOT NULL,
  company          text NOT NULL,
  location         text,
  url              text NOT NULL,
  description_md   text NOT NULL DEFAULT '',
  posted_at        timestamptz,
  raw              jsonb NOT NULL DEFAULT '{}',
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_jobs_run_source_extid
  ON ext_career_ops.jobs(run_id, source_slug, external_id);
CREATE INDEX IF NOT EXISTS idx_jobs_run
  ON ext_career_ops.jobs(run_id);

-- ── matches ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ext_career_ops.matches (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id          uuid NOT NULL REFERENCES ext_career_ops.runs(id) ON DELETE CASCADE,
  job_id          uuid NOT NULL REFERENCES ext_career_ops.jobs(id) ON DELETE CASCADE,
  score           numeric(5,2) NOT NULL,           -- 0.00..100.00
  rationale_md    text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_matches_run_score
  ON ext_career_ops.matches(run_id, score DESC);
CREATE INDEX IF NOT EXISTS idx_matches_job
  ON ext_career_ops.matches(job_id);

-- ── tailored_resumes ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ext_career_ops.tailored_resumes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id        uuid NOT NULL REFERENCES ext_career_ops.matches(id) ON DELETE CASCADE,
  resume_md       text NOT NULL,
  pdf_blob_path   text,                            -- nullable until rendered
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tailored_match
  ON ext_career_ops.tailored_resumes(match_id);

-- ── ats_scores ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ext_career_ops.ats_scores (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id        uuid NOT NULL REFERENCES ext_career_ops.matches(id) ON DELETE CASCADE,
  score           int NOT NULL,                    -- 0..100
  rationale_md    text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ats_match
  ON ext_career_ops.ats_scores(match_id);

-- ── RLS (mirror seo-auditor pattern: enable + user-isolation policies) ──
ALTER TABLE ext_career_ops.resumes          ENABLE ROW LEVEL SECURITY;
ALTER TABLE ext_career_ops.runs             ENABLE ROW LEVEL SECURITY;
ALTER TABLE ext_career_ops.jobs             ENABLE ROW LEVEL SECURITY;
ALTER TABLE ext_career_ops.matches          ENABLE ROW LEVEL SECURITY;
ALTER TABLE ext_career_ops.tailored_resumes ENABLE ROW LEVEL SECURITY;
ALTER TABLE ext_career_ops.ats_scores       ENABLE ROW LEVEL SECURITY;

-- TODO(slice-1d): real auth + RLS audit on every ext_* schema. For now,
-- runtime uses service-role client which bypasses RLS; policies are
-- placeholders so a future authed UI gets correct isolation by default.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies
                 WHERE schemaname = 'ext_career_ops'
                   AND tablename  = 'resumes'
                   AND policyname = 'resumes_user_isolation') THEN
    CREATE POLICY resumes_user_isolation ON ext_career_ops.resumes
      FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies
                 WHERE schemaname = 'ext_career_ops'
                   AND tablename  = 'runs'
                   AND policyname = 'runs_user_isolation') THEN
    CREATE POLICY runs_user_isolation ON ext_career_ops.runs
      FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

-- jobs/matches/tailored_resumes/ats_scores inherit user via run_id; access
-- through runs is the canonical path. Skip per-table RLS policies until
-- Slice 1d's RLS audit decides whether to inline user_id on every row.

GRANT USAGE ON SCHEMA ext_career_ops TO postgres, service_role, authenticated;
GRANT ALL ON ALL TABLES    IN SCHEMA ext_career_ops TO postgres, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA ext_career_ops TO postgres, service_role;
