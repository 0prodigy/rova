-- =============================================================================
-- Migration 010 — Billing extend: multi-provider key vault + plan seeds
-- Phase 2 v3 / Slice 2g-billing
-- =============================================================================
-- Slice 2b shipped the billing schema skeleton (plans / subscriptions /
-- webhook_event) plus user_llm_keys from migration 003. Slice 2g-billing
-- closes the loop:
--
--   1. user_llm_keys becomes a multi-key vault per user. Migration 003 had
--      UNIQUE(user_id) which limited each user to a single key across all
--      providers. The architect plan §"Multi-provider key vault deltas"
--      lifts that, adds {label, last_test_status, last_test_at,
--      last_used_at, is_default} columns, and enforces "one default per
--      (user, provider)" via a partial unique index.
--
--      The set_user_llm_key RPC from 003 used ON CONFLICT (user_id) DO
--      UPDATE which depends on the dropped unique constraint. Replace
--      with `add_user_llm_key` (insert-only, returns id) and
--      `update_user_llm_key_test_status` (test-status writeback). The
--      old upsert RPC has zero in-tree callers so it's deleted outright.
--
--   2. plans rows seeded with the architect-plan §2g pricing tiers:
--      free / weekly / pro_monthly / pro_annual / enterprise. Razorpay
--      plan ids are placeholders (`plan_test_seed_<slug>`) — operator
--      replaces these post-Razorpay-dashboard-setup per the
--      .rova/runbooks/razorpay-setup.md runbook. Enterprise is "contact"
--      priced per architect plan: this migration drops NOT NULL on
--      plans.amount_inr / amount_usd (migration 005 declared them NOT
--      NULL) so Enterprise can seed with NULL/NULL amounts +
--      contact_sales:true in feature_flags → the settings UI renders a
--      mailto: CTA, never a checkout call.
--
--   3. webhook_event from Slice 2b already matches architect plan §2g
--      (idempotency on UNIQUE razorpay_event_id). No-op verified by
--      reading 005 — kept here as a comment so Slice-2g maintainers
--      don't have to chase the schema across two files.
--
--   4. Decision 3 (orchestrator-ratified): usage_events is NOT touched
--      this slice. Run-gate counts via agent_runs.{user_id,
--      product_surface, created_at} directly; the spurious
--      `cost.db_write_failed: column "provider" does not exist` warning
--      is a Phase-3 cleanup task logged to .rova/learnings.jsonl.
--
-- All statements are idempotent (CREATE … IF NOT EXISTS, DO blocks,
-- INSERT … ON CONFLICT DO NOTHING) so re-running against a partially
-- migrated cloud DB is safe.
-- =============================================================================

-- ── 1. user_llm_keys: multi-provider key vault deltas ───────────────────────

-- Drop the old single-key-per-user uniqueness. Postgres names this
-- constraint after the column on a UNIQUE column constraint; we look
-- it up dynamically rather than hard-coding the name in case the
-- generator picked a different label across environments.
DO $$
DECLARE
  cname text;
BEGIN
  SELECT conname INTO cname
    FROM pg_constraint
   WHERE conrelid = 'public.user_llm_keys'::regclass
     AND contype  = 'u'
     AND conkey   = ARRAY[
       (SELECT attnum FROM pg_attribute
          WHERE attrelid = 'public.user_llm_keys'::regclass
            AND attname  = 'user_id')
     ]
   LIMIT 1;
  IF cname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.user_llm_keys DROP CONSTRAINT %I', cname);
  END IF;
END $$;

ALTER TABLE public.user_llm_keys
  ADD COLUMN IF NOT EXISTS label             text,
  ADD COLUMN IF NOT EXISTS last_test_status  text NOT NULL DEFAULT 'untested',
  ADD COLUMN IF NOT EXISTS last_test_at      timestamptz,
  ADD COLUMN IF NOT EXISTS is_default        bool NOT NULL DEFAULT false;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.user_llm_keys'::regclass
       AND conname  = 'user_llm_keys_last_test_status_chk'
  ) THEN
    ALTER TABLE public.user_llm_keys
      ADD CONSTRAINT user_llm_keys_last_test_status_chk
      CHECK (last_test_status IN ('untested', 'ok', 'failed'));
  END IF;
END $$;

-- Partial unique index: one default per (user, provider) only when
-- is_default = true. Lets a user have multiple keys per provider and
-- exactly one of them flagged default.
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_llm_keys_default_per_provider
  ON public.user_llm_keys(user_id, provider)
  WHERE is_default;

CREATE INDEX IF NOT EXISTS ix_user_llm_keys_user_provider
  ON public.user_llm_keys(user_id, provider);

-- ── 2. RPC replacements for the dropped upsert ──────────────────────────────
-- The 003 set_user_llm_key RPC had ON CONFLICT (user_id) DO UPDATE
-- which depended on the now-dropped UNIQUE(user_id). It has zero
-- in-tree callers (verified via grep across app/src + rova-agent/src
-- + system on 2026-05-02). Drop it and ship a clean insert-only RPC
-- that returns the new row id, plus a test-status writeback.

DROP FUNCTION IF EXISTS public.set_user_llm_key(uuid, text, text, text, numeric, text);

CREATE OR REPLACE FUNCTION public.add_user_llm_key(
  p_user        uuid,
  p_provider    text,
  p_key         text,
  p_fingerprint text,
  p_cap         numeric,
  p_label       text,
  p_crypt_key   text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  new_id uuid;
  has_existing bool;
BEGIN
  -- First key for (user, provider) becomes default automatically.
  SELECT EXISTS (
    SELECT 1 FROM public.user_llm_keys
     WHERE user_id = p_user AND provider = p_provider
  ) INTO has_existing;

  INSERT INTO public.user_llm_keys
    (user_id, provider, encrypted_key, key_fingerprint, daily_usd_cap,
     label, last_validated_at, is_default)
  VALUES
    (p_user, p_provider, pgp_sym_encrypt(p_key, p_crypt_key), p_fingerprint,
     p_cap, p_label, now(), NOT has_existing)
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_user_llm_key_test_status(
  p_id          uuid,
  p_user        uuid,
  p_status      text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
BEGIN
  IF p_status NOT IN ('untested', 'ok', 'failed') THEN
    RAISE EXCEPTION 'invalid p_status %, must be untested|ok|failed', p_status;
  END IF;
  UPDATE public.user_llm_keys
     SET last_test_status = p_status,
         last_test_at     = now()
   WHERE id = p_id AND user_id = p_user;
END;
$$;

REVOKE ALL ON FUNCTION public.add_user_llm_key(uuid, text, text, text, numeric, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_user_llm_key_test_status(uuid, uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.add_user_llm_key(uuid, text, text, text, numeric, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.update_user_llm_key_test_status(uuid, uuid, text) TO service_role;

-- ── 3. plans seed rows ──────────────────────────────────────────────────────
-- Razorpay plan ids are placeholders. Operator replaces post-dashboard-setup
-- per .rova/runbooks/razorpay-setup.md. Re-running this migration only
-- INSERTs missing slugs; existing rows (with operator-edited Razorpay ids)
-- are NEVER overwritten (ON CONFLICT (slug) DO NOTHING).

-- Migration 005 declared amount_inr / amount_usd as NOT NULL. The architect
-- plan §"Pricing tiers (seed plans)" prices Enterprise as "contact" with no
-- numeric amount, and Decision 1 (orchestrator-ratified) is to model that as
-- NULL amounts rather than encoding a bogus 0 + contact_sales flag pair.
-- Drop the NOT NULL before the seed so the Enterprise row can land cleanly.
-- Both ALTERs are idempotent (no-op if already nullable).
ALTER TABLE public.plans ALTER COLUMN amount_inr DROP NOT NULL;
ALTER TABLE public.plans ALTER COLUMN amount_usd DROP NOT NULL;

INSERT INTO public.plans (slug, razorpay_plan_id_test, razorpay_plan_id_live,
                          interval, amount_inr, amount_usd,
                          run_cap_per_month, feature_flags, is_active)
VALUES
  ('free',
   NULL, NULL,
   'free',     0,     0,    1,
   '{"tier": "free"}'::jsonb, true),
  ('weekly',
   'plan_test_seed_weekly',     NULL,
   'weekly',   399,   499,  20,
   '{"tier": "weekly", "razorpay_kind": "order"}'::jsonb, true),
  ('pro_monthly',
   'plan_test_seed_pro_monthly', NULL,
   'monthly',  1499,  1900, 30,
   '{"tier": "pro", "razorpay_kind": "subscription", "pdf_export": true, "chat_nudges": true}'::jsonb,
   true),
  ('pro_annual',
   'plan_test_seed_pro_annual',  NULL,
   'annual',   14999, 18900, 360,
   '{"tier": "pro", "razorpay_kind": "subscription", "pdf_export": true, "chat_nudges": true, "annual_discount_pct": 17}'::jsonb,
   true),
  ('enterprise',
   NULL, NULL,
   'annual',   NULL,  NULL,  NULL,
   '{"tier": "enterprise", "contact_sales": true}'::jsonb, true)
ON CONFLICT (slug) DO NOTHING;

-- Enterprise carries NULL amounts + contact_sales:true. The settings UI's
-- plan card branches on feature_flags->>'contact_sales' = 'true' to render
-- a mailto: CTA instead of a checkout button; the NULL amounts are the
-- canonical "no self-serve price" signal for any other consumer (admin
-- views, exports) that doesn't read feature_flags.

-- ── 4. webhook_event idempotency check (no-op verification) ─────────────────
-- Already shipped by migration 005. UNIQUE(razorpay_event_id) and the
-- idempotency contract are present. This migration documents the
-- assumption so future work can verify in one place.
DO $$
DECLARE
  has_unique bool;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.webhook_event'::regclass
       AND contype  = 'u'
       AND pg_get_constraintdef(oid) ILIKE '%razorpay_event_id%'
  ) INTO has_unique;
  IF NOT has_unique THEN
    RAISE EXCEPTION
      'webhook_event lacks UNIQUE(razorpay_event_id) — Slice 2b assumption broken';
  END IF;
END $$;
