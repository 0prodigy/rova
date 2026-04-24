-- =============================================================================
-- Migration 003 — subscriptions + billing enums
-- =============================================================================

-- ── Enum: billing provider ───────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE billing_provider AS ENUM (
    'razorpay',
    'stripe'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Enum: subscription tier ──────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE subscription_tier AS ENUM (
    'free',
    'starter',
    'pro',
    'enterprise'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Table: subscriptions ─────────────────────────────────────────────────
-- One row per user subscription / billing account.
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  tier                  subscription_tier NOT NULL DEFAULT 'free',
  billing_provider      billing_provider NOT NULL DEFAULT 'razorpay',
  -- Razorpay fields
  razorpay_customer_id  text,
  razorpay_subscription_id text,
  -- Stripe fields
  stripe_customer_id    text,
  stripe_subscription_id text,
  -- Common billing fields
  amount_usd            numeric(10,2),
  trial_eligible        boolean NOT NULL DEFAULT false,
  trial_ends_at         timestamptz,
  billing_region        text,
  -- Status
  status                text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'past_due', 'suspended', 'cancelled')),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  cancelled_at          timestamptz
);

COMMENT ON TABLE public.subscriptions IS
  'User billing subscription. Supports dual-gateway (Razorpay + Stripe) per ADR-008.';

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id    ON public.subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_tier       ON public.subscriptions(tier);
CREATE INDEX IF NOT EXISTS idx_subscriptions_status     ON public.subscriptions(status);

-- ── RLS ───────────────────────────────────────────────────────────────────
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "subscriptions_user_isolation"
    ON public.subscriptions FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
