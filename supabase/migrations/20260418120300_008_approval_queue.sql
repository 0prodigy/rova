-- =============================================================================
-- Migration 008 — approval_queue
-- Depends on: 005_agent_runs.sql
-- Human-in-the-loop approval queue. Agent-drafted actions land here; user
-- approves/rejects in UI; Inngest resumes the run on approval.
-- =============================================================================
-- ROLLBACK:
--   DROP TABLE IF EXISTS public.approval_queue CASCADE;
--   DROP TYPE IF EXISTS approval_status;
--   DROP TYPE IF EXISTS approval_action_type;
-- =============================================================================

-- ── Enum: action types eligible for approval ──────────────────────────────────
DO $$ BEGIN
  CREATE TYPE approval_action_type AS ENUM (
    'linkedin_comment',
    'linkedin_connect_deeplink',  -- draft link for user to click
    'linkedin_dm',
    'instagram_comment',
    'instagram_follow',
    'instagram_dm',
    'post_publish'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Enum: approval lifecycle ──────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE approval_status AS ENUM (
    'pending',       -- waiting for user decision
    'approved',      -- user approved; Inngest will resume run
    'rejected',      -- user rejected; run continues with rejection signal
    'sent',          -- approved + platform action confirmed
    'failed',        -- approved + platform action failed
    'expired',       -- user did not respond within TTL
    'auto_approved'  -- auto-approved per user's auto_approve settings in profiles
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Table: approval_queue ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.approval_queue (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES public.profiles(id)    ON DELETE CASCADE,
  run_id          uuid NOT NULL REFERENCES public.agent_runs(id)  ON DELETE CASCADE,
  step_id         uuid          REFERENCES public.agent_steps(id) ON DELETE SET NULL,
  action_type     approval_action_type NOT NULL,
  status          approval_status NOT NULL DEFAULT 'pending',
  -- Agent-drafted content (post text, DM body, comment, etc.)
  draft_content   text NOT NULL,
  -- Platform + target (who/what the action targets)
  platform        text NOT NULL,
  target_handle   text,
  target_url      text,
  -- Reasoning the agent used to produce this action (shown in UI)
  reasoning       text,
  -- Structured action payload (platform-specific args)
  action_payload  jsonb NOT NULL DEFAULT '{}',
  -- Idempotency key: run_id:node_id:attempt
  idempotency_key text UNIQUE,
  -- Platform outcome after send (platform_post_id, error code, etc.)
  platform_result jsonb,
  -- Expiry for auto-expire (default 7 days)
  expires_at      timestamptz NOT NULL DEFAULT (now() + INTERVAL '7 days'),
  created_at      timestamptz NOT NULL DEFAULT now(),
  reviewed_at     timestamptz,
  reviewer_note   text
);

COMMENT ON TABLE public.approval_queue IS
  'Human-in-the-loop queue. Agent enqueues actions here; Inngest event '
  'rova/run.approved resumes the run after user approves.';

CREATE INDEX IF NOT EXISTS idx_approval_user_status ON public.approval_queue(user_id, status);
CREATE INDEX IF NOT EXISTS idx_approval_run_id      ON public.approval_queue(run_id);
CREATE INDEX IF NOT EXISTS idx_approval_expires_at  ON public.approval_queue(expires_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_approval_created_at  ON public.approval_queue(created_at DESC);

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE public.approval_queue ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "approval_queue_user_isolation"
    ON public.approval_queue FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── pg_cron: expire pending approvals ─────────────────────────────────────────
-- Uncomment after pg_cron is enabled:
-- SELECT cron.schedule(
--   'expire-approval-queue',
--   '0 * * * *',
--   $$UPDATE public.approval_queue
--     SET status = 'expired'
--     WHERE status = 'pending' AND expires_at < now()$$
-- );
