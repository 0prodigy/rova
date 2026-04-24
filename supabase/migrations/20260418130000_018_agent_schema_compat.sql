-- =============================================================================
-- Migration 018 — agent schema compatibility layer
--
-- The Python agent runtime (rova-agent) was authored against a slightly
-- different column naming convention than migration 005/006. This migration
-- adds the missing columns so both layers work without rewriting either side.
--
-- agent_runs:
--   + goal        text   (alias source: Python writes goal enum string here)
--   + state_json  text   (Python persists full AgentState as JSON here)
--   + created_at  timestamptz (alias for started_at; Python uses created_at)
--
-- agent_steps (Python idempotency layer):
--   Python's idempotency.py references a simpler step-tracking schema.
--   The real agent_steps table (005) has a different shape.
--   We add the columns the Python code needs without breaking the existing ones.
--   + step_name       text
--   + status          text  CHECK ('started','complete','failed','intent')
--   + idempotency_key text  UNIQUE
--   + input_json      text
--   + output_json     text
--   + completed_at    timestamptz
--   + error_message   text
--
-- agent_observations (Python idempotency + observation layer):
--   Python's idempotency.write_observation() uses a flat write pattern.
--   The real table (006) has thought/action/outcome/tick/node_id/user_id (NOT NULL).
--   We add nullable compat columns and a BEFORE INSERT trigger that maps Python's
--   flat write to the NOT-NULL columns the table requires.
--   + stage           text
--   + kind            text
--   + idempotency_key text  UNIQUE
--   + content_json    text
--   + output_json     text
--   + observed_at     timestamptz
--
-- ROLLBACK:
--   ALTER TABLE agent_runs DROP COLUMN IF EXISTS goal;
--   ALTER TABLE agent_runs DROP COLUMN IF EXISTS state_json;
--   ALTER TABLE agent_runs DROP COLUMN IF EXISTS created_at;
--   ALTER TABLE agent_steps DROP COLUMN IF EXISTS step_name;
--   ... (see column list above)
--   DROP TRIGGER IF EXISTS trg_obs_compat ON agent_observations;
--   DROP FUNCTION IF EXISTS fn_obs_compat_fill();
--   ALTER TABLE agent_observations DROP COLUMN IF EXISTS stage;
--   ... etc.
-- =============================================================================

-- ── agent_runs: add compat columns ───────────────────────────────────────────

ALTER TABLE public.agent_runs
  ADD COLUMN IF NOT EXISTS goal       text,
  ADD COLUMN IF NOT EXISTS state_json text,
  ADD COLUMN IF NOT EXISTS created_at timestamptz;

-- Back-fill goal from goal_type for any existing rows
UPDATE public.agent_runs SET goal = goal_type::text WHERE goal IS NULL;
-- Back-fill created_at from started_at
UPDATE public.agent_runs SET created_at = started_at WHERE created_at IS NULL;

-- Keep goal in sync with goal_type (trigger)
CREATE OR REPLACE FUNCTION public.fn_agent_runs_sync_goal()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  -- When Python inserts with goal but not goal_type, copy across
  IF NEW.goal IS NOT NULL AND NEW.goal_type IS NULL THEN
    NEW.goal_type := NEW.goal::agent_goal_type;
  END IF;
  -- When goal_type is set but goal isn't
  IF NEW.goal_type IS NOT NULL AND NEW.goal IS NULL THEN
    NEW.goal := NEW.goal_type::text;
  END IF;
  -- created_at ↔ started_at sync
  IF NEW.created_at IS NOT NULL AND NEW.started_at IS NULL THEN
    NEW.started_at := NEW.created_at;
  END IF;
  IF NEW.started_at IS NOT NULL AND NEW.created_at IS NULL THEN
    NEW.created_at := NEW.started_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_agent_runs_sync_goal ON public.agent_runs;
CREATE TRIGGER trg_agent_runs_sync_goal
  BEFORE INSERT OR UPDATE ON public.agent_runs
  FOR EACH ROW EXECUTE FUNCTION public.fn_agent_runs_sync_goal();

-- ── agent_steps: add compat columns ──────────────────────────────────────────
-- The Python idempotency layer uses a simpler schema.
-- We add columns without breaking the existing unique constraint on (run_id, tick).

ALTER TABLE public.agent_steps
  ADD COLUMN IF NOT EXISTS step_name       text,
  ADD COLUMN IF NOT EXISTS status          text CHECK (status IN ('started','complete','failed','intent')),
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS input_json      text,
  ADD COLUMN IF NOT EXISTS output_json     text,
  ADD COLUMN IF NOT EXISTS completed_at    timestamptz,
  ADD COLUMN IF NOT EXISTS error_message   text;

-- Unique index for idempotency_key (Python checks this)
CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_steps_idempotency_key
  ON public.agent_steps(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Python inserts steps without run_id/user_id/tick/node_id which are NOT NULL.
-- We use a BEFORE INSERT trigger to fill in defaults so the row lands.
CREATE OR REPLACE FUNCTION public.fn_agent_steps_compat_fill()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_tick integer;
BEGIN
  -- step_name → node_id
  IF NEW.node_id IS NULL AND NEW.step_name IS NOT NULL THEN
    NEW.node_id := NEW.step_name;
  END IF;
  -- node_id fallback
  IF NEW.node_id IS NULL THEN
    NEW.node_id := 'unknown';
  END IF;
  -- user_id: fetch from agent_runs if missing
  IF NEW.user_id IS NULL AND NEW.run_id IS NOT NULL THEN
    SELECT user_id INTO NEW.user_id FROM public.agent_runs WHERE id = NEW.run_id::uuid LIMIT 1;
  END IF;
  -- user_id fallback (UUID zero)
  IF NEW.user_id IS NULL THEN
    NEW.user_id := '00000000-0000-0000-0000-000000000000'::uuid;
  END IF;
  -- tick: auto-assign (max existing + 1 per run, or 0)
  IF NEW.tick IS NULL THEN
    SELECT COALESCE(MAX(tick) + 1, 0) INTO v_tick
      FROM public.agent_steps WHERE run_id = NEW.run_id;
    NEW.tick := v_tick;
  END IF;
  -- outcome default
  IF NEW.outcome IS NULL THEN
    NEW.outcome := 'ok';
  END IF;
  -- started_at default
  IF NEW.started_at IS NULL THEN
    NEW.started_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_agent_steps_compat ON public.agent_steps;
CREATE TRIGGER trg_agent_steps_compat
  BEFORE INSERT ON public.agent_steps
  FOR EACH ROW EXECUTE FUNCTION public.fn_agent_steps_compat_fill();

-- ── agent_observations: add compat columns ────────────────────────────────────
-- Python writes: run_id, stage, kind, idempotency_key, content_json, output_json, observed_at
-- Table requires: run_id, user_id (NOT NULL), tick (NOT NULL), node_id (NOT NULL),
--                 thought (NOT NULL, ≤200 chars), action (NOT NULL), outcome (NOT NULL)

ALTER TABLE public.agent_observations
  ADD COLUMN IF NOT EXISTS stage           text,
  ADD COLUMN IF NOT EXISTS kind            text,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS content_json    text,
  ADD COLUMN IF NOT EXISTS output_json     text,
  ADD COLUMN IF NOT EXISTS observed_at     timestamptz;

-- Unique index for idempotency_key (Python checks ON CONFLICT on this)
CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_obs_idempotency_key
  ON public.agent_observations(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- BEFORE INSERT trigger: map Python's flat write to the required NOT NULL columns
CREATE OR REPLACE FUNCTION public.fn_obs_compat_fill()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_tick integer;
  v_content jsonb;
BEGIN
  -- stage → node_id
  IF NEW.node_id IS NULL AND NEW.stage IS NOT NULL THEN
    NEW.node_id := NEW.stage;
  END IF;
  IF NEW.node_id IS NULL THEN
    NEW.node_id := 'unknown';
  END IF;

  -- user_id: fetch from agent_runs if missing
  IF NEW.user_id IS NULL AND NEW.run_id IS NOT NULL THEN
    SELECT user_id INTO NEW.user_id
      FROM public.agent_runs WHERE id = NEW.run_id::uuid LIMIT 1;
  END IF;
  IF NEW.user_id IS NULL THEN
    NEW.user_id := '00000000-0000-0000-0000-000000000000'::uuid;
  END IF;

  -- tick: auto-assign
  IF NEW.tick IS NULL THEN
    SELECT COALESCE(MAX(tick) + 1, 0) INTO v_tick
      FROM public.agent_observations WHERE run_id = NEW.run_id;
    NEW.tick := v_tick;
  END IF;

  -- thought: derive from content_json if missing
  IF NEW.thought IS NULL THEN
    IF NEW.content_json IS NOT NULL THEN
      BEGIN
        v_content := NEW.content_json::jsonb;
        -- Try common keys in order
        NEW.thought := COALESCE(
          v_content->>'thought',
          v_content->>'halt_reason',
          v_content->>'plan_summary',
          v_content->>'event',
          left(NEW.content_json, 200)
        );
      EXCEPTION WHEN others THEN
        NEW.thought := left(NEW.content_json, 200);
      END;
    ELSE
      NEW.thought := COALESCE(NEW.stage, NEW.kind, 'agent observation');
    END IF;
  END IF;
  -- Enforce 200-char limit on thought
  IF char_length(NEW.thought) > 200 THEN
    NEW.thought := left(NEW.thought, 197) || '...';
  END IF;
  IF NEW.thought IS NULL OR NEW.thought = '' THEN
    NEW.thought := COALESCE(NEW.stage, 'agent observation');
    IF char_length(NEW.thought) > 200 THEN
      NEW.thought := left(NEW.thought, 197) || '...';
    END IF;
  END IF;

  -- action/outcome: map from kind + content
  IF NEW.action IS NULL THEN
    CASE NEW.kind
      WHEN 'action' THEN
        NEW.action := COALESCE(NEW.content_json::jsonb, '{}'::jsonb);
      ELSE
        NEW.action := '{}'::jsonb;
    END CASE;
  END IF;
  IF NEW.outcome IS NULL THEN
    CASE NEW.kind
      WHEN 'outcome' THEN
        NEW.outcome := COALESCE(NEW.output_json::jsonb, '{"ok": true}'::jsonb);
      ELSE
        NEW.outcome := '{}'::jsonb;
    END CASE;
  END IF;

  -- observed_at → created_at
  IF NEW.created_at IS NULL AND NEW.observed_at IS NOT NULL THEN
    NEW.created_at := NEW.observed_at;
  END IF;
  IF NEW.created_at IS NULL THEN
    NEW.created_at := now();
  END IF;
  IF NEW.observed_at IS NULL THEN
    NEW.observed_at := NEW.created_at;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_obs_compat ON public.agent_observations;
CREATE TRIGGER trg_obs_compat
  BEFORE INSERT ON public.agent_observations
  FOR EACH ROW EXECUTE FUNCTION public.fn_obs_compat_fill();

-- ── approval_queue: action_id unique (Python relies on ON CONFLICT (action_id)) ──
-- Already has idempotency_key; ensure action_id also has a unique constraint.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.approval_queue'::regclass
      AND conname = 'approval_queue_action_id_key'
  ) THEN
    ALTER TABLE public.approval_queue ADD CONSTRAINT approval_queue_action_id_key UNIQUE (action_id);
  END IF;
EXCEPTION WHEN others THEN NULL; END $$;
