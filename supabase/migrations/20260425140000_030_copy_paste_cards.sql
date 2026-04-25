-- =============================================================================
-- Migration 030 — copy_paste_cards: enum value only (Wave C6: HITL-Composer)
--
-- Postgres rule: a new enum value cannot be referenced in the SAME transaction
-- it was added in. We split this from the column-add migration so each runs
-- in its own psql -1 transaction (see scripts/db/apply-local-migrations.sh).
--
-- Depends on: 008_approval_queue.sql
-- Idempotent: yes (ADD VALUE IF NOT EXISTS).
-- =============================================================================
-- ROLLBACK: enum values cannot be dropped; leaving 'copy_paste_card' is safe.
-- =============================================================================

ALTER TYPE approval_action_type ADD VALUE IF NOT EXISTS 'copy_paste_card';
