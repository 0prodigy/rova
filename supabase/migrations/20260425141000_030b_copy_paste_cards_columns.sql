-- =============================================================================
-- Migration 030b — copy_paste_cards: columns + CHECK constraints + index.
-- Pairs with 030 (enum value add). MUST run in a separate transaction
-- after 030 commits so the CHECK constraints can reference 'copy_paste_card'.
--
-- Depends on: 030 (copy_paste_cards enum value).
-- Idempotent: yes.
-- =============================================================================
-- ROLLBACK:
--   ALTER TABLE public.approval_queue
--     DROP COLUMN IF EXISTS card_title,
--     DROP COLUMN IF EXISTS destination_url_card,
--     DROP COLUMN IF EXISTS instructions_card,
--     DROP COLUMN IF EXISTS confirm_action_card;
--   ALTER TABLE public.approval_queue
--     DROP CONSTRAINT IF EXISTS approval_queue_card_body_len,
--     DROP CONSTRAINT IF EXISTS approval_queue_card_instructions_len,
--     DROP CONSTRAINT IF EXISTS approval_queue_card_confirm_values;
-- =============================================================================

-- 1. Card metadata columns (body lives in existing draft_content)
ALTER TABLE public.approval_queue
  ADD COLUMN IF NOT EXISTS card_title             text,
  ADD COLUMN IF NOT EXISTS destination_url_card   text,
  ADD COLUMN IF NOT EXISTS instructions_card      text,
  ADD COLUMN IF NOT EXISTS confirm_action_card    text;

-- 2. CHECK: body length when action_type='copy_paste_card'
DO $$ BEGIN
  ALTER TABLE public.approval_queue
    ADD CONSTRAINT approval_queue_card_body_len
    CHECK (
      action_type <> 'copy_paste_card'
      OR (length(draft_content) BETWEEN 50 AND 4000)
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. CHECK: instructions length
DO $$ BEGIN
  ALTER TABLE public.approval_queue
    ADD CONSTRAINT approval_queue_card_instructions_len
    CHECK (
      action_type <> 'copy_paste_card'
      OR (instructions_card IS NULL OR length(instructions_card) <= 500)
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 4. CHECK: confirm_action_card values when set
DO $$ BEGIN
  ALTER TABLE public.approval_queue
    ADD CONSTRAINT approval_queue_card_confirm_values
    CHECK (
      confirm_action_card IS NULL
      OR confirm_action_card IN ('i_did_it', 'skip', 'reject')
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 5. Partial index for `GET /api/goals/[id]/cards` ordering
CREATE INDEX IF NOT EXISTS idx_approval_run_card
  ON public.approval_queue (run_id, created_at DESC)
  WHERE action_type = 'copy_paste_card';

COMMENT ON COLUMN public.approval_queue.card_title IS
  'Wave C6: short title for copy-paste card UI; NULL for non-card rows.';
COMMENT ON COLUMN public.approval_queue.destination_url_card IS
  'Wave C6: URL the user pastes into.';
COMMENT ON COLUMN public.approval_queue.instructions_card IS
  'Wave C6: short HOW-TO for the user (≤500 chars).';
COMMENT ON COLUMN public.approval_queue.confirm_action_card IS
  'Wave C6: i_did_it | skip | reject. Updated when user confirms.';
