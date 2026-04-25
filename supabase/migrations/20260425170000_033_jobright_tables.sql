-- =============================================================================
-- Migration 033 — Jobright tables (resumes, application_tracker, networking)
-- Idempotent. Designed for parity with the Jobright.ai feature surface.
-- =============================================================================

-- ── Enums (idempotent) ───────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE public.user_resume_source AS ENUM ('upload', 'paste', 'generated');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.application_status AS ENUM (
    'saved', 'applied', 'interview', 'offer', 'rejected', 'withdrawn'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.networking_source AS ENUM ('linkedin', 'alumni', 'manual');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Table: user_resumes ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_resumes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL,
  name          text NOT NULL,
  source        public.user_resume_source NOT NULL DEFAULT 'upload',
  storage_path  text,
  raw_text      text,
  ats_score     numeric(5,2),
  is_primary    boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_user_resumes_user_id ON public.user_resumes(user_id);
CREATE INDEX IF NOT EXISTS idx_user_resumes_primary ON public.user_resumes(user_id, is_primary);

-- ── Table: application_tracker ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.application_tracker (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL,
  run_id              uuid,
  job_title           text NOT NULL,
  company             text NOT NULL,
  job_url             text,
  status              public.application_status NOT NULL DEFAULT 'saved',
  notes               text,
  last_action_at      timestamptz,
  next_action_due_at  timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_application_tracker_user_id ON public.application_tracker(user_id);
CREATE INDEX IF NOT EXISTS idx_application_tracker_status  ON public.application_tracker(user_id, status);

-- ── Table: networking_contacts ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.networking_contacts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL,
  name            text NOT NULL,
  title           text,
  company         text,
  profile_url     text,
  relevance_score numeric(5,2),
  source          public.networking_source NOT NULL DEFAULT 'manual',
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_networking_user_id ON public.networking_contacts(user_id);

-- ── RLS ──────────────────────────────────────────────────────────────────
ALTER TABLE public.user_resumes          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_tracker   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.networking_contacts   ENABLE ROW LEVEL SECURITY;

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

-- ── Storage bucket for resumes ───────────────────────────────────────────
DO $$ BEGIN
  INSERT INTO storage.buckets (id, name, public)
  VALUES ('resumes', 'resumes', false)
  ON CONFLICT (id) DO NOTHING;
EXCEPTION WHEN undefined_table THEN NULL; END $$;

-- ── Bootstrap dev profile (so dev-mode UUID inserts work without auth) ──
DO $$ BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    '00000000-0000-0000-0000-000000000001'::uuid,
    'dev@rova.local',
    'Rova Dev User'
  )
  ON CONFLICT (id) DO NOTHING;
EXCEPTION WHEN foreign_key_violation THEN
  -- profiles.id FKs auth.users; on hosted Supabase this insert is skipped
  NULL;
WHEN others THEN NULL;
END $$;

-- =============================================================================
-- End migration 033
-- =============================================================================
