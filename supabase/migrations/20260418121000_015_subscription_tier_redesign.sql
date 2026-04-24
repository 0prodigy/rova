-- =============================================================================
-- Migration 015 — subscription_tier enum redesign
-- Depends on: 003_subscriptions.sql, 013_subscription_extensions.sql
-- ADR-008: Remove {free, starter, pro, business}; introduce {launch, growth, scale}.
-- No free plan; 7-day Launch trial instead.
--
-- Data migration:
--   free     → NULL + trial_eligible = true  (prompted to start Launch trial)
--   starter  → launch
--   pro      → growth
--   business → scale
--
-- Zero-downtime two-phase approach:
--   Phase 1: Create new type + staging columns → UPDATE map → swap → drop old.
--   This is a single migration file (not split across deploys) because
--   Supabase migrations run in a single transaction.
-- =============================================================================
-- ROLLBACK (requires manual data recovery from backup):
--   This migration is NOT safely reversible without a data backup because
--   the old enum type is dropped. Take a pg_dump before running.
--   If you must rollback:
--     1. Restore from snapshot.
--     2. OR: manually recreate subscription_tier enum with old values
--        and restore columns. Not automated here by design.
-- =============================================================================

-- ── Phase 1a: Create the new enum ────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE subscription_tier_new AS ENUM ('launch', 'growth', 'scale');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Phase 1b: Add staging columns ─────────────────────────────────────────────
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS subscription_tier_new subscription_tier_new;

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS tier_new subscription_tier_new;

-- ── Phase 1c: Populate staging columns (data migration) ───────────────────────

-- profiles.subscription_tier → subscription_tier_new
UPDATE public.profiles
SET
  subscription_tier_new = CASE subscription_tier::text
    WHEN 'starter'  THEN 'launch'::subscription_tier_new
    WHEN 'pro'      THEN 'growth'::subscription_tier_new
    WHEN 'business' THEN 'scale' ::subscription_tier_new
    WHEN 'free'     THEN NULL  -- free users get NULL; see trial_eligible below
    ELSE NULL
  END,
  -- Mark previously-free users as trial-eligible (7-day Launch trial on next login)
  trial_eligible = CASE
    WHEN subscription_tier::text = 'free' THEN true
    ELSE trial_eligible  -- preserve existing value
  END;

-- subscriptions.tier → tier_new
UPDATE public.subscriptions
SET tier_new = CASE tier::text
  WHEN 'starter'  THEN 'launch'::subscription_tier_new
  WHEN 'pro'      THEN 'growth'::subscription_tier_new
  WHEN 'business' THEN 'scale' ::subscription_tier_new
  ELSE NULL
END;

-- ── Phase 2a: Drop old columns ────────────────────────────────────────────────
ALTER TABLE public.profiles     DROP COLUMN IF EXISTS subscription_tier;
ALTER TABLE public.subscriptions DROP COLUMN IF EXISTS tier;

-- ── Phase 2b: Rename staging columns to canonical names ──────────────────────
ALTER TABLE public.profiles      RENAME COLUMN subscription_tier_new TO subscription_tier;
ALTER TABLE public.subscriptions  RENAME COLUMN tier_new TO tier;

-- ── Phase 2c: Swap enum types ─────────────────────────────────────────────────
-- Can only drop the old type after all columns referencing it are dropped.
DO $$ BEGIN
  DROP TYPE subscription_tier;
EXCEPTION WHEN undefined_object THEN NULL;
         WHEN dependent_objects_still_exist THEN
           RAISE EXCEPTION 'Cannot drop subscription_tier: dependent objects remain. '
             'Check for other columns or functions using this type.';
END $$;

ALTER TYPE subscription_tier_new RENAME TO subscription_tier;

-- ── Phase 2d: Restore NOT NULL / DEFAULT on subscriptions.tier ────────────────
-- subscriptions.tier may be NULL for 'free' users who had no paid subscription.
-- That is acceptable; NULL tier means "no active paid subscription."
-- Add a comment to document the intent.
COMMENT ON COLUMN public.subscriptions.tier IS
  'Subscription tier. NULL = no active paid subscription (e.g. former free-tier '
  'user who has not started a trial). Enum: launch | growth | scale.';

COMMENT ON COLUMN public.profiles.subscription_tier IS
  'Active tier from the subscriptions table, denormalized for fast access. '
  'NULL = no active subscription. Previously-free users: NULL + trial_eligible=true.';

-- ── Free-tier user grace window documentation ─────────────────────────────────
-- Former free-tier users (subscription_tier IS NULL, trial_eligible = true):
--   1. On next login the UI routes to a one-click Launch trial flow
--      (see /dashboard/pricing?reason=trial_required).
--   2. 30-day grace: agent actions blocked, account data read-only.
--   3. After 30 days without starting a trial, agent features are fully gated.
--   4. Notification is emitted via Supabase Realtime or an Inngest event
--      (rova/user.free_tier_expired) — handled outside this migration.

-- ── Index on new column ───────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_subscriptions_tier_new
  ON public.subscriptions(tier);
CREATE INDEX IF NOT EXISTS idx_profiles_subscription_tier_new
  ON public.profiles(subscription_tier);
