-- =============================================================================
-- Migration 016 — Add razorpay_subscription_id to subscriptions table
--                + waitlist_usd_billing table (if not yet created)
-- Depends on: 003_subscriptions.sql, 013_subscription_extensions.sql
-- Brief: 30 (billing server-side)
-- =============================================================================
-- ROLLBACK:
--   DROP TABLE IF EXISTS public.waitlist_usd_billing CASCADE;
--   ALTER TABLE public.subscriptions DROP COLUMN IF EXISTS razorpay_subscription_id;
-- =============================================================================

-- ── razorpay_subscription_id column ──────────────────────────────────────────
-- Distinct from razorpay_order_id (one-time orders).
-- Subscription IDs have the form sub_xxx from the Razorpay Subscriptions API.
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS razorpay_subscription_id text;

-- Unique constraint (one sub per sub_id)
DO $$ BEGIN
  ALTER TABLE public.subscriptions
    ADD CONSTRAINT subscriptions_razorpay_subscription_id_key
    UNIQUE (razorpay_subscription_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_subscriptions_razorpay_sub
  ON public.subscriptions(razorpay_subscription_id)
  WHERE razorpay_subscription_id IS NOT NULL;

COMMENT ON COLUMN public.subscriptions.razorpay_subscription_id IS
  'Razorpay subscription ID (sub_xxx) from the Subscriptions API. '
  'Distinct from razorpay_order_id which is used for one-time orders.';

-- ── waitlist_usd_billing table ────────────────────────────────────────────────
-- Captures emails of users who want USD (Stripe) billing once it goes live.
CREATE TABLE IF NOT EXISTS public.waitlist_usd_billing (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT waitlist_usd_billing_email_key UNIQUE (email)
);

COMMENT ON TABLE public.waitlist_usd_billing IS
  'USD billing waitlist. Populated by POST /api/waitlist/usd when Stripe is disabled. '
  'Used to notify users when Stripe goes live.';

-- RLS: service-role only (no user-facing access needed)
ALTER TABLE public.waitlist_usd_billing ENABLE ROW LEVEL SECURITY;
-- (No policies — service role bypasses RLS)
