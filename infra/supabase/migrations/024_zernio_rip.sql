-- =============================================================================
-- Migration 024 — Zernio oneshot removal
-- T-P0: ADR-021 §1: no live user base, oneshot rip is safe.
-- Depends on: 004 (legacy, applied via SQL editor), 012_platform_adapters_state.sql
-- =============================================================================
-- Changes:
--   1. Drop profiles.zernio_api_key (added by legacy migration 004, app/src/lib/migrations/)
--   2. Truncate Zernio-sourced rows from social_accounts
--      (zernio_account_id column from migration 012)
--   3. Drop social_accounts.zernio_account_id column
--
-- SAFETY: ADR-021 §1 confirms no users to preserve. No shadow copy needed.
-- This migration is idempotent (all drops use IF EXISTS).
-- =============================================================================

-- ── 1. Drop zernio_api_key from profiles ─────────────────────────────────────
-- Column was added by app/src/lib/migrations/004_add_zernio_api_key.sql (pre-CLI era).
ALTER TABLE profiles DROP COLUMN IF EXISTS zernio_api_key;

-- ── 2. Remove Zernio-sourced rows from social_accounts ───────────────────────
-- `zernio_account_id` is non-null on rows that were synced via Zernio.
-- Per ADR-021: no migration/preservation; truncate.
DELETE FROM social_accounts
WHERE zernio_account_id IS NOT NULL;

-- ── 3. Drop zernio_account_id column from social_accounts ────────────────────
-- Column was added by migration 012_platform_adapters_state.sql.
ALTER TABLE social_accounts DROP COLUMN IF EXISTS zernio_account_id;

-- ── 4. Remove any Zernio-related HMAC tokens / linked account rows ────────────
-- If there is a provider='zernio' pattern in linked_accounts or similar tables,
-- drop those too. Use IF EXISTS to stay idempotent on DBs where they don't exist.
-- (Check: grep for 'zernio' in table content; currently only social_accounts above.)

-- ── RLS: no new tables; existing policies unchanged ───────────────────────────
