-- =============================================================================
-- Migration 020 — approval_queue.run_id optional (compose-originated approvals)
-- Depends on: 008_approval_queue.sql
-- -----------------------------------------------------------------------------
-- Rationale: the approval_queue was originally agent-only (F-07/F-08 runs).
-- Per Blocker #5 of the customer audit, we now unify the Compose page's
-- manual approval flow into approval_queue. Manual drafts have no agent run,
-- so run_id must be nullable.
-- =============================================================================
-- ROLLBACK:
--   UPDATE public.approval_queue SET run_id = '00000000-0000-0000-0000-000000000000'::uuid WHERE run_id IS NULL;
--   ALTER TABLE public.approval_queue ALTER COLUMN run_id SET NOT NULL;
-- =============================================================================

ALTER TABLE public.approval_queue
  ALTER COLUMN run_id DROP NOT NULL;

COMMENT ON COLUMN public.approval_queue.run_id IS
  'Agent run this approval belongs to. NULL when the approval originated '
  'from the Compose page (manual draft, no agent loop).';
