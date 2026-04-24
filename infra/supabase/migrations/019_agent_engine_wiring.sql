-- =============================================================================
-- Migration 019 — agent engine wiring for the generic goal execution engine
-- Depends on: 005_agent_runs.sql, 008_approval_queue.sql, 018_goals_redesign.sql
-- =============================================================================
-- Changes:
--   1. Extend `agent_goal_type` enum with all generic goal types.
--   2. Add `goal` text column to agent_runs (stores arbitrary goal string).
--   3. Add `state_json` text column to agent_runs (Python-authored AgentState JSON).
--   4. Add `status_summary` text column to agent_runs (human-readable tick summary).
--   5. Add `platform` text column to agent_runs (primary platform for the run).
--   6. Add `created_at` column to agent_runs.
--   7. Add `action_id` text column to approval_queue (links back to ActionRef.action_id).
--   8. Add `content` text column to approval_queue.
--   9. Add `predicted_impact` numeric column to approval_queue.
--  10. Add `decided_at` timestamptz column to approval_queue.
--  11. Add `decided_by` text column to approval_queue.
--  12. Add `rejection_reason` text column to approval_queue.
--  13. Add `directives_pending` text[] column to goals (user mid-run instructions).
--  14. Add `status_summary` text column to goals (latest agent tick summary).
--  15. Add unique index on approval_queue(action_id) for idempotency.
-- =============================================================================

-- ── 1. Extend agent_goal_type enum ───────────────────────────────────────────

DO $$ BEGIN ALTER TYPE agent_goal_type ADD VALUE IF NOT EXISTS 'grow_followers';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN ALTER TYPE agent_goal_type ADD VALUE IF NOT EXISTS 'increase_engagement';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN ALTER TYPE agent_goal_type ADD VALUE IF NOT EXISTS 'build_authority';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN ALTER TYPE agent_goal_type ADD VALUE IF NOT EXISTS 'drive_traffic';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN ALTER TYPE agent_goal_type ADD VALUE IF NOT EXISTS 'generate_leads';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN ALTER TYPE agent_goal_type ADD VALUE IF NOT EXISTS 'brand_awareness';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN ALTER TYPE agent_goal_type ADD VALUE IF NOT EXISTS 'get_interviews';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN ALTER TYPE agent_goal_type ADD VALUE IF NOT EXISTS 'land_collabs';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN ALTER TYPE agent_goal_type ADD VALUE IF NOT EXISTS 'user_defined';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 2–6. Extend agent_runs ───────────────────────────────────────────────────

-- `goal` — raw text copy of goal type (allows arbitrary user_defined strings
--           without requiring every value to be in the enum)
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS goal          text;
-- Back-fill from goal_type for existing rows
UPDATE agent_runs SET goal = goal_type::text WHERE goal IS NULL;

-- `state_json` — Python-serialised AgentState (text to avoid JSONB coercion issues)
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS state_json    text;

-- `status_summary` — human-readable summary written by the agent each tick
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS status_summary text NOT NULL DEFAULT '';

-- `platform` — primary platform for the run
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS platform      text;

-- `created_at` — creation timestamp (started_at already exists; created_at is alias)
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS created_at    timestamptz NOT NULL DEFAULT now();

-- Index for common query: user's active runs
CREATE INDEX IF NOT EXISTS idx_agent_runs_user_status
  ON agent_runs(user_id, status);

-- Index for cron: all active runs
CREATE INDEX IF NOT EXISTS idx_agent_runs_status_updated
  ON agent_runs(status, updated_at);

-- ── 7–12. Extend approval_queue ──────────────────────────────────────────────

-- `action_id` — links back to ActionRef.action_id in AgentState
ALTER TABLE approval_queue ADD COLUMN IF NOT EXISTS action_id        text;

-- `content` — the drafted text / action payload (post text, DM text, etc.)
ALTER TABLE approval_queue ADD COLUMN IF NOT EXISTS content          text;

-- `predicted_impact` — 0..1 score from the agent (used for sorting in the UI)
ALTER TABLE approval_queue ADD COLUMN IF NOT EXISTS predicted_impact numeric(4,3) DEFAULT 0.5;

-- `decided_at` — timestamp when user made the decision
ALTER TABLE approval_queue ADD COLUMN IF NOT EXISTS decided_at       timestamptz;

-- `decided_by` — 'user' | 'auto' | 'timeout'
ALTER TABLE approval_queue ADD COLUMN IF NOT EXISTS decided_by       text;

-- `rejection_reason` — optional text from user
ALTER TABLE approval_queue ADD COLUMN IF NOT EXISTS rejection_reason text;

-- Unique index on action_id for ON CONFLICT idempotency
CREATE UNIQUE INDEX IF NOT EXISTS uidx_approval_queue_action_id
  ON approval_queue(action_id)
  WHERE action_id IS NOT NULL;

-- ── 13–14. Extend goals ───────────────────────────────────────────────────────

-- `directives_pending` — user posts mid-run instructions here; agent consumes each tick
ALTER TABLE goals ADD COLUMN IF NOT EXISTS directives_pending  text[] NOT NULL DEFAULT '{}';

-- `status_summary` — latest agent tick summary written to goal for UI display
ALTER TABLE goals ADD COLUMN IF NOT EXISTS status_summary      text NOT NULL DEFAULT '';

-- ── 15. Agent observations: ensure idempotency_key index ─────────────────────

-- agent_observations may have been created without a unique index on idempotency_key
CREATE UNIQUE INDEX IF NOT EXISTS uidx_agent_observations_idem
  ON agent_observations(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ── RLS: new columns inherit table-level policies (no new policies needed) ────
