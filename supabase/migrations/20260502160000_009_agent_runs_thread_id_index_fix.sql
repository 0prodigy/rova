-- Migration 009 — Drop incorrect unique constraint on agent_runs.thread_id;
-- replace with non-unique index for lookup + partial-unique for HITL invariant.
--
-- WHY:
--   The HITL re-dispatch design (Phase 2 Slice 2f, see
--   app/src/app/api/chat/[thread_id]/message/route.ts:handleHitlResponse) is:
--     - many agent_runs rows per thread_id (initial run, plus one row per
--       re-dispatch, plus future user-nudged runs in the same goal)
--     - at any moment only ONE run per thread can be in status='awaiting_human'
--   The baseline migration 001 (line 1006) created
--     CREATE UNIQUE INDEX uidx_agent_runs_thread_id
--       ON public.agent_runs(thread_id) WHERE thread_id IS NOT NULL
--   which enforced "one run per thread, ever" — incompatible with re-dispatch.
--   Surfaced via orchestrator-side end-to-end smoke (2026-05-02): the second
--   `open_run` call with the same thread_id raised UniqueViolationError.
--
-- WHAT:
--   1. Drop the buggy uniqueness.
--   2. Add a non-unique btree index for chat-message route lookups.
--   3. Add a partial unique index that enforces the actual invariant:
--      one awaiting_human run per thread at a time.
--
-- IDEMPOTENT: DROP IF EXISTS + CREATE INDEX IF NOT EXISTS.

BEGIN;

DROP INDEX IF EXISTS public.uidx_agent_runs_thread_id;

-- Non-unique lookup index — chat-message route filters by thread_id + status.
CREATE INDEX IF NOT EXISTS idx_agent_runs_thread_id
  ON public.agent_runs (thread_id)
  WHERE thread_id IS NOT NULL;

-- Partial unique index enforcing "at most one awaiting_human run per thread."
-- (status enum value 'awaiting_human' from migration 001.)
CREATE UNIQUE INDEX IF NOT EXISTS uidx_agent_runs_one_awaiting_human_per_thread
  ON public.agent_runs (thread_id)
  WHERE thread_id IS NOT NULL AND status = 'awaiting_human';

COMMIT;
