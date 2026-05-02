-- =============================================================================
-- Migration 005 — Multi-tenant RLS hardening + billing tables
-- Phase 2 v3 / Slice 2b
-- =============================================================================
-- Slice 2a flipped the project from single-tenant to multi-tenant SaaS. Two
-- gaps remain after the baseline (001) + user_llm_keys (003) migrations:
--
--   1. `ext_seo_auditor.*` tables predate multi-tenancy. They have no
--      `user_id` column and no RLS policies — every authed user could read
--      every audit. Add `user_id` (nullable; legacy rows fall through to the
--      service-role-only path under RLS), enable RLS, install policies.
--
--   2. `ext_career_ops.*` enabled RLS on jobs/matches/tailored_resumes/
--      ats_scores at slice-1c time but never wrote policies — under RLS that
--      is *deny-all* for non-service-role callers. Add policies that walk
--      `run_id → runs.user_id`.
--
-- This migration also seeds the billing tables architecturally required by
-- Slice 2g — `plans` (public read), `subscriptions` (per-user), and
-- `webhook_event` (service-role only, idempotency log). Tables are needed
-- now so RLS policies are in place from day one; the Razorpay webhook
-- handler + checkout UI land in Slice 2g.
--
-- All statements are idempotent (CREATE … IF NOT EXISTS, DO blocks gated on
-- pg_policies) so re-running against a partially-migrated cloud DB is safe.
-- =============================================================================

-- ── ext_seo_auditor: add user_id, enable RLS, install policies ──────────────

ALTER TABLE ext_seo_auditor.audits
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS ix_audits_user_id ON ext_seo_auditor.audits(user_id);

ALTER TABLE ext_seo_auditor.audits                ENABLE ROW LEVEL SECURITY;
ALTER TABLE ext_seo_auditor.pages                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE ext_seo_auditor.findings              ENABLE ROW LEVEL SECURITY;
ALTER TABLE ext_seo_auditor.action_plans          ENABLE ROW LEVEL SECURITY;
ALTER TABLE ext_seo_auditor.action_plan_summaries ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='ext_seo_auditor' AND tablename='audits' AND policyname='audits_user_isolation') THEN
    CREATE POLICY audits_user_isolation ON ext_seo_auditor.audits
      FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='ext_seo_auditor' AND tablename='pages' AND policyname='pages_user_isolation') THEN
    CREATE POLICY pages_user_isolation ON ext_seo_auditor.pages
      FOR ALL USING (EXISTS (SELECT 1 FROM ext_seo_auditor.audits a WHERE a.id = pages.audit_id AND a.user_id = auth.uid()))
      WITH CHECK   (EXISTS (SELECT 1 FROM ext_seo_auditor.audits a WHERE a.id = pages.audit_id AND a.user_id = auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='ext_seo_auditor' AND tablename='findings' AND policyname='findings_user_isolation') THEN
    CREATE POLICY findings_user_isolation ON ext_seo_auditor.findings
      FOR ALL USING (EXISTS (SELECT 1 FROM ext_seo_auditor.audits a WHERE a.id = findings.audit_id AND a.user_id = auth.uid()))
      WITH CHECK   (EXISTS (SELECT 1 FROM ext_seo_auditor.audits a WHERE a.id = findings.audit_id AND a.user_id = auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='ext_seo_auditor' AND tablename='action_plans' AND policyname='action_plans_user_isolation') THEN
    CREATE POLICY action_plans_user_isolation ON ext_seo_auditor.action_plans
      FOR ALL USING (EXISTS (SELECT 1 FROM ext_seo_auditor.audits a WHERE a.id = action_plans.audit_id AND a.user_id = auth.uid()))
      WITH CHECK   (EXISTS (SELECT 1 FROM ext_seo_auditor.audits a WHERE a.id = action_plans.audit_id AND a.user_id = auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='ext_seo_auditor' AND tablename='action_plan_summaries' AND policyname='action_plan_summaries_user_isolation') THEN
    CREATE POLICY action_plan_summaries_user_isolation ON ext_seo_auditor.action_plan_summaries
      FOR ALL USING (EXISTS (SELECT 1 FROM ext_seo_auditor.audits a WHERE a.id = action_plan_summaries.audit_id AND a.user_id = auth.uid()))
      WITH CHECK   (EXISTS (SELECT 1 FROM ext_seo_auditor.audits a WHERE a.id = action_plan_summaries.audit_id AND a.user_id = auth.uid()));
  END IF;
END $$;

GRANT USAGE ON SCHEMA ext_seo_auditor TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ext_seo_auditor TO authenticated;

-- ── ext_career_ops: backfill missing child policies ─────────────────────────
-- jobs / matches / tailored_resumes / ats_scores were ENABLE'd in 001_init
-- without policies. Walk run_id → runs.user_id; tailored_resumes/ats_scores
-- walk match_id → matches → runs.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='ext_career_ops' AND tablename='jobs' AND policyname='jobs_user_isolation') THEN
    CREATE POLICY jobs_user_isolation ON ext_career_ops.jobs
      FOR ALL USING (EXISTS (SELECT 1 FROM ext_career_ops.runs r WHERE r.id = jobs.run_id AND r.user_id = auth.uid()))
      WITH CHECK   (EXISTS (SELECT 1 FROM ext_career_ops.runs r WHERE r.id = jobs.run_id AND r.user_id = auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='ext_career_ops' AND tablename='matches' AND policyname='matches_user_isolation') THEN
    CREATE POLICY matches_user_isolation ON ext_career_ops.matches
      FOR ALL USING (EXISTS (SELECT 1 FROM ext_career_ops.runs r WHERE r.id = matches.run_id AND r.user_id = auth.uid()))
      WITH CHECK   (EXISTS (SELECT 1 FROM ext_career_ops.runs r WHERE r.id = matches.run_id AND r.user_id = auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='ext_career_ops' AND tablename='tailored_resumes' AND policyname='tailored_resumes_user_isolation') THEN
    CREATE POLICY tailored_resumes_user_isolation ON ext_career_ops.tailored_resumes
      FOR ALL USING (EXISTS (
        SELECT 1 FROM ext_career_ops.matches m
          JOIN ext_career_ops.runs r ON r.id = m.run_id
        WHERE m.id = tailored_resumes.match_id AND r.user_id = auth.uid()))
      WITH CHECK (EXISTS (
        SELECT 1 FROM ext_career_ops.matches m
          JOIN ext_career_ops.runs r ON r.id = m.run_id
        WHERE m.id = tailored_resumes.match_id AND r.user_id = auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='ext_career_ops' AND tablename='ats_scores' AND policyname='ats_scores_user_isolation') THEN
    CREATE POLICY ats_scores_user_isolation ON ext_career_ops.ats_scores
      FOR ALL USING (EXISTS (
        SELECT 1 FROM ext_career_ops.matches m
          JOIN ext_career_ops.runs r ON r.id = m.run_id
        WHERE m.id = ats_scores.match_id AND r.user_id = auth.uid()))
      WITH CHECK (EXISTS (
        SELECT 1 FROM ext_career_ops.matches m
          JOIN ext_career_ops.runs r ON r.id = m.run_id
        WHERE m.id = ats_scores.match_id AND r.user_id = auth.uid()));
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ext_career_ops TO authenticated;

-- ── plans (public catalog, no per-user data) ────────────────────────────────
-- Public read so /pricing can render without auth; writes restricted to
-- service-role (admin seeds). The Razorpay plan_id columns split test/live
-- per architect plan §2g — selector at runtime via RAZORPAY_MODE.

CREATE TABLE IF NOT EXISTS public.plans (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                     text NOT NULL UNIQUE,           -- free|weekly|pro_monthly|pro_annual
  razorpay_plan_id_test    text,
  razorpay_plan_id_live    text,
  interval                 text NOT NULL,                  -- weekly|monthly|annual|free
  amount_inr               int  NOT NULL,
  amount_usd               int  NOT NULL,
  run_cap_per_month        int,                            -- null = unlimited
  feature_flags            jsonb NOT NULL DEFAULT '{}',
  is_active                bool NOT NULL DEFAULT true,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='plans' AND policyname='plans_public_read') THEN
    CREATE POLICY plans_public_read ON public.plans
      FOR SELECT USING (true);
  END IF;
END $$;

GRANT SELECT ON public.plans TO anon, authenticated;
GRANT ALL    ON public.plans TO service_role;

-- ── subscriptions (per-user) ────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id                            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                       uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  razorpay_customer_id          text,
  razorpay_subscription_id      text,
  plan_id                       uuid REFERENCES public.plans(id) ON DELETE SET NULL,
  status                        text NOT NULL DEFAULT 'authenticated'
                                  CHECK (status IN ('active','authenticated','paused','cancelled','expired','halted','past_due')),
  current_period_start          timestamptz,
  current_period_end            timestamptz,
  cancel_at_period_end          bool NOT NULL DEFAULT false,
  created_at                    timestamptz NOT NULL DEFAULT now(),
  updated_at                    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_subscriptions_user_id ON public.subscriptions(user_id);
CREATE INDEX IF NOT EXISTS ix_subscriptions_razorpay_sub_id ON public.subscriptions(razorpay_subscription_id);

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='subscriptions' AND policyname='subscriptions_select_own') THEN
    CREATE POLICY subscriptions_select_own ON public.subscriptions
      FOR SELECT USING (auth.uid() = user_id);
  END IF;
  -- Writes happen via service-role from the webhook handler; no insert/update/
  -- delete policy for authenticated callers.
END $$;

GRANT SELECT ON public.subscriptions TO authenticated;
GRANT ALL    ON public.subscriptions TO service_role;

-- ── webhook_event (idempotency log; service-role only) ──────────────────────

CREATE TABLE IF NOT EXISTS public.webhook_event (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  razorpay_event_id   text NOT NULL UNIQUE,
  event_type          text NOT NULL,
  payload_jsonb       jsonb NOT NULL,
  received_at         timestamptz NOT NULL DEFAULT now(),
  processed_at        timestamptz
);

CREATE INDEX IF NOT EXISTS ix_webhook_event_processed_at ON public.webhook_event(processed_at);

-- Enable RLS so default-deny applies to authenticated/anon (no policies → no
-- access). Only service-role bypasses RLS, which is the architect's intent.
ALTER TABLE public.webhook_event ENABLE ROW LEVEL SECURITY;

GRANT ALL ON public.webhook_event TO service_role;
-- Explicitly REVOKE from anon/authenticated as belt-and-suspenders next to RLS.
REVOKE ALL ON public.webhook_event FROM anon, authenticated;

-- ── updated_at touch triggers for new tables ────────────────────────────────
-- The shared `public.fn_touch_updated_at` trigger function was created in 001.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_plans_touch_updated_at') THEN
    CREATE TRIGGER trg_plans_touch_updated_at BEFORE UPDATE ON public.plans
      FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_subscriptions_touch_updated_at') THEN
    CREATE TRIGGER trg_subscriptions_touch_updated_at BEFORE UPDATE ON public.subscriptions
      FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
  END IF;
EXCEPTION
  WHEN undefined_function THEN
    -- fn_touch_updated_at not present (older baseline); skip silently. Bare
    -- updates still work; updated_at simply won't auto-refresh.
    NULL;
END $$;
