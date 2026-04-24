-- =============================================================================
-- Migration 013 — subscription extensions + profiles extensions
--                + processed_webhook_events
-- Depends on: 003_subscriptions.sql
-- ADR-008: Dual billing gateway (Razorpay INR + Stripe USD).
-- =============================================================================
-- ROLLBACK:
--   DROP TABLE IF EXISTS public.processed_webhook_events CASCADE;
--   ALTER TABLE public.subscriptions
--     DROP COLUMN IF EXISTS billing_provider,
--     DROP COLUMN IF EXISTS stripe_customer_id,
--     DROP COLUMN IF EXISTS stripe_subscription_id,
--     DROP COLUMN IF EXISTS amount_usd,
--     DROP COLUMN IF EXISTS trial_eligible,
--     DROP COLUMN IF EXISTS trial_ends_at,
--     DROP COLUMN IF EXISTS billing_region;
--   ALTER TABLE public.profiles
--     DROP COLUMN IF EXISTS brand_voice,
--     DROP COLUMN IF EXISTS goal_params,
--     DROP COLUMN IF EXISTS auto_approve,
--     DROP COLUMN IF EXISTS preferred_currency,
--     DROP COLUMN IF EXISTS trial_eligible;
--   DROP TYPE IF EXISTS billing_provider;
-- =============================================================================

-- ── Enum: billing provider ────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE billing_provider AS ENUM ('razorpay', 'stripe');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Extend subscriptions table ────────────────────────────────────────────────
-- Dual-gateway columns (ADR-008)
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS billing_provider billing_provider NOT NULL DEFAULT 'razorpay',
  ADD COLUMN IF NOT EXISTS stripe_customer_id text,
  ADD COLUMN IF NOT EXISTS stripe_subscription_id text,
  ADD COLUMN IF NOT EXISTS amount_usd numeric(10,2),
  -- Trial support: 7-day Launch trial (credit-card-required)
  ADD COLUMN IF NOT EXISTS trial_eligible boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz,
  -- Billing region for geo-routing ('IN' → Razorpay, else → Stripe)
  ADD COLUMN IF NOT EXISTS billing_region text;

COMMENT ON COLUMN public.subscriptions.billing_provider IS
  'Which payment gateway processed this subscription. IN users → razorpay; '
  'everyone else → stripe (env-gated until Stripe keys land).';
COMMENT ON COLUMN public.subscriptions.trial_eligible IS
  'True if this subscription row represents a 7-day Launch trial.';

-- ── Extend profiles table ─────────────────────────────────────────────────────
ALTER TABLE public.profiles
  -- Agent brand voice (populated from memory_kind=brand_voice long-term memory)
  ADD COLUMN IF NOT EXISTS brand_voice jsonb,
  -- Per-goal config overrides (e.g. max_actions_per_day, target_platforms)
  ADD COLUMN IF NOT EXISTS goal_params jsonb,
  -- Auto-approve settings: { "post_publish": true, "linkedin_comment": false }
  ADD COLUMN IF NOT EXISTS auto_approve jsonb NOT NULL DEFAULT '{}',
  -- User's preferred billing currency: 'INR' | 'USD'
  ADD COLUMN IF NOT EXISTS preferred_currency text CHECK (preferred_currency IN ('INR','USD')),
  -- Whether this user is eligible to start a trial (cleared after trial start)
  ADD COLUMN IF NOT EXISTS trial_eligible boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.auto_approve IS
  'Per-action-type auto-approval settings. Keys are approval_action_type values. '
  'If true, approval_queue rows for that type are auto-approved without user review.';
COMMENT ON COLUMN public.profiles.preferred_currency IS
  'User override for billing currency. NULL = use geo-routing.';

-- ── Table: processed_webhook_events ───────────────────────────────────────────
-- Idempotency table for Razorpay + Stripe webhooks. Prevents double-processing.
CREATE TABLE IF NOT EXISTS public.processed_webhook_events (
  -- 'razorpay' | 'stripe'
  provider    text NOT NULL,
  -- Webhook event ID from the provider (e.g. Razorpay event_id, Stripe evt_xxx)
  event_id    text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  -- Event type for debugging (e.g. 'payment.captured', 'invoice.paid')
  event_type  text,
  -- Raw payload hash for audit
  payload_hash text,
  PRIMARY KEY (provider, event_id)
);

COMMENT ON TABLE public.processed_webhook_events IS
  'Idempotency store for billing webhooks. Before processing any event, check '
  'if (provider, event_id) already exists. If yes, skip. Write atomically with '
  'the subscription update.';

CREATE INDEX IF NOT EXISTS idx_webhook_events_processed_at
  ON public.processed_webhook_events(processed_at DESC);

-- ── RLS ───────────────────────────────────────────────────────────────────────
-- processed_webhook_events is service-role-only (no user data).
-- We enable RLS but grant no policies to client roles.
ALTER TABLE public.processed_webhook_events ENABLE ROW LEVEL SECURITY;
-- (No policies — service role bypasses RLS; anon/authenticated get no access)

-- ── Indexes on new subscriptions columns ─────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_subscriptions_stripe_customer
  ON public.subscriptions(stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_subscriptions_trial_ends
  ON public.subscriptions(trial_ends_at) WHERE trial_ends_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_subscriptions_billing_provider
  ON public.subscriptions(billing_provider);
