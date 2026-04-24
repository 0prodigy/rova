-- =============================================================================
-- Migration 021 — agent_questions (Action Center HITL question queue)
-- Depends on: 005_agent_runs.sql, 006_agent_observations.sql
-- -----------------------------------------------------------------------------
-- Ticket: T-W5-02 — Action Center
--
-- Companion to approval_queue but distinct in purpose:
--   - approval_queue: agent proposes OUTBOUND actions; user approves/rejects.
--   - agent_questions: agent asks INBOUND clarifying questions mid-run; user
--                      answers free-text or from options. Inngest resumes the
--                      waiting stage on the rova/question.answered.<id> event.
--
-- Never merge the two tables. Different lifecycle, different UI surface.
-- =============================================================================
-- ROLLBACK:
--   DROP TABLE IF EXISTS public.agent_questions CASCADE;
--   DROP TYPE  IF EXISTS agent_question_status;
-- =============================================================================

-- ── Enum: question lifecycle ─────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE agent_question_status AS ENUM (
    'pending',     -- waiting for user answer
    'answered',    -- user provided an answer; Inngest will resume run
    'skipped',     -- user chose to skip; agent continues with best-guess fallback
    'expired',     -- not answered in TTL
    'cancelled'    -- run was cancelled before answer
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Table: agent_questions ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.agent_questions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES public.profiles(id)     ON DELETE CASCADE,
  run_id          uuid NOT NULL REFERENCES public.agent_runs(id)   ON DELETE CASCADE,
  step_id         uuid          REFERENCES public.agent_steps(id)  ON DELETE SET NULL,
  -- Question content
  question_text   text NOT NULL CHECK (char_length(question_text) <= 500),
  reasoning       text,                       -- why the agent is asking (shown in UI)
  options         jsonb NOT NULL DEFAULT '[]'::jsonb, -- Array<{value, label}> — empty = free-text
  -- Answer content
  answer_value    text,                       -- value the user picked or typed
  answer_note     text,                       -- optional free-text amend
  -- Lifecycle
  status          agent_question_status NOT NULL DEFAULT 'pending',
  -- Idempotency: run_id:tick:node_id — second ask_user in same slot hits the
  -- existing row. UNIQUE gives the tool a clean "SELECT existing on conflict" path.
  idempotency_key text UNIQUE,
  -- Expiry: default 24h, enforced in the tool (cap 72h)
  expires_at      timestamptz NOT NULL DEFAULT (now() + INTERVAL '24 hours'),
  created_at      timestamptz NOT NULL DEFAULT now(),
  answered_at     timestamptz,
  -- Arbitrary context the agent stored when asking (which node, what branch, etc.)
  context         jsonb NOT NULL DEFAULT '{}'::jsonb
);

COMMENT ON TABLE public.agent_questions IS
  'Human-in-the-loop INBOUND question queue (Action Center). '
  'Agent asks; Inngest event rova/question.answered.<id> resumes the run.';

-- ── Indexes ──────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_agent_questions_user_status
  ON public.agent_questions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_agent_questions_run_id
  ON public.agent_questions(run_id);
CREATE INDEX IF NOT EXISTS idx_agent_questions_expires
  ON public.agent_questions(expires_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_agent_questions_created
  ON public.agent_questions(created_at DESC);

-- ── RLS ──────────────────────────────────────────────────────────────────────
ALTER TABLE public.agent_questions ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "agent_questions_user_isolation"
    ON public.agent_questions FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Service-role bypass is automatic for the service role key (used by Next.js
-- API routes via createServiceClient() and by the Python agent via asyncpg
-- with SUPABASE_SERVICE_ROLE_KEY auth on the direct DB URL).

-- ── pg_cron: expire pending questions ────────────────────────────────────────
-- Uncomment after pg_cron is enabled in the project:
-- SELECT cron.schedule(
--   'expire-agent-questions',
--   '*/10 * * * *',
--   $$UPDATE public.agent_questions
--       SET status = 'expired'
--     WHERE status = 'pending' AND expires_at < now()$$
-- );
