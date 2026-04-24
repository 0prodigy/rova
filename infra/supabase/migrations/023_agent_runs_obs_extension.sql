-- =============================================================================
-- Migration 023 — agent_runs observability extension + prereq_spec
-- T-P0: ADR-028 §Layer-1 durable state + ADR-031 capability doctrine
-- Depends on: 005_agent_runs.sql, 019_agent_engine_wiring.sql
-- =============================================================================
-- Adds to agent_runs:
--   current_node_id  text       — which LangGraph node is executing
--   current_thought  text       — ≤200-char terse thought (anti-verbosity)
--   wait_reason      enum       — why the run is paused (intake/prereq_fix/…)
--   wait_ref         uuid       — FK to the waiting artifact (approval row, etc.)
--   next_tick_at     timestamptz — when Inngest resumes this run
--   goal_metric      jsonb      — KPI vector {metric: value, target: n}
--   prereq_spec      jsonb      — ADR-031: {required:[],accelerator:[],informational:[]}
--
-- IMPORTANT: Every LangGraph node writes these in the SAME transaction as its
-- side effect. No "log later" patterns (PRINCIPLES.md §2).
-- =============================================================================

-- ── 1. Create enum agent_wait_reason ─────────────────────────────────────────
-- 'none' means run is active (not waiting on anything).
-- Must be created before the column that references it.
DO $$ BEGIN
  CREATE TYPE agent_wait_reason AS ENUM (
    'intake',
    'prereq_fix',
    'approval',
    'replan_confirm',
    'scheduled',
    'none'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 2. Extend agent_runs with observability columns ───────────────────────────

-- `current_node_id` — LangGraph node name currently executing or last completed
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS current_node_id text;

-- `current_thought` — ≤200-char structured thought written by the node
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS current_thought text;

-- `wait_reason` — why the run is not advancing; defaults to 'none' (active)
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS wait_reason agent_wait_reason NOT NULL DEFAULT 'none';

-- `wait_ref` — UUID FK to the artifact we're waiting on
--   e.g. approval_queue.id when wait_reason='approval'
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS wait_ref uuid;

-- `next_tick_at` — timestamp when Inngest will resume this run
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS next_tick_at timestamptz;

-- `goal_metric` — KPI vector updated each tick
--   shape: {"metric_name": {"value": n, "target": m}, ...}
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS goal_metric jsonb NOT NULL DEFAULT '{}';

-- `prereq_spec` — ADR-031 capability doctrine manifest
--   shape: {"required": [...], "accelerator": [...], "informational": [...]}
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS prereq_spec jsonb NOT NULL DEFAULT '{}';

-- ── 3. Indexes ────────────────────────────────────────────────────────────────

-- Fast lookup: runs waiting for a specific artifact (e.g. an approval)
CREATE INDEX IF NOT EXISTS idx_agent_runs_wait_ref
  ON agent_runs(wait_ref)
  WHERE wait_ref IS NOT NULL;

-- Fast lookup: scheduled runs (Inngest cron picker)
CREATE INDEX IF NOT EXISTS idx_agent_runs_next_tick_at
  ON agent_runs(next_tick_at)
  WHERE next_tick_at IS NOT NULL;

-- Fast lookup: runs currently in a particular wait state
CREATE INDEX IF NOT EXISTS idx_agent_runs_wait_reason
  ON agent_runs(wait_reason)
  WHERE wait_reason != 'none';

-- ── 4. RLS: new columns inherit table-level policies (no new policies needed) ─
-- The existing "agent_runs_user_isolation" policy covers all columns.
-- No changes to RLS here.
