-- =============================================================================
-- Migration 004 — legacy subscription fields on profiles
-- Kept for backward compatibility during schema migration.
-- Later redesigned in 015_subscription_tier_redesign.sql (ADR-008).
-- =============================================================================

-- ── Enum: legacy subscription tier ────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE subscription_tier_legacy AS ENUM (
    'free',
    'starter',
    'pro',
    'business'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Add legacy subscription fields to profiles ────────────────────────────
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS subscription_tier subscription_tier_legacy NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS subscription_renewed_at timestamptz;

COMMENT ON COLUMN public.profiles.subscription_tier IS
  'DEPRECATED: moved to subscriptions.tier in migration 015. Kept for 0-downtime migration.';
COMMENT ON COLUMN public.profiles.subscription_renewed_at IS
  'DEPRECATED: legacy field.';
