-- =============================================================================
-- Migration 032 — agent_runs.params (Wave E goals API expectation)
--
-- Adds the `params` jsonb column the v3 routes/goals.py INSERT expects.
-- `state` already exists as the canonical run-state jsonb; `params` is the
-- frozen intake payload (required_values, kind hints) that doesn't get mutated
-- by the graph.
--
-- Depends on: 005_agent_runs.sql.
-- Idempotent: yes (ADD COLUMN IF NOT EXISTS).
-- =============================================================================
-- ROLLBACK:
--   ALTER TABLE public.agent_runs DROP COLUMN IF EXISTS params;
-- =============================================================================

ALTER TABLE public.agent_runs
  ADD COLUMN IF NOT EXISTS params jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.agent_runs.params IS
  'Wave E: frozen intake payload (goal_kind, required_values). Distinct from `state` which is the live agent state mutated each tick.';
