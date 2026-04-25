-- =============================================================================
-- Migration 031 — skill_library: status + scope columns (Wave C7: Learner)
--
-- Adds the lifecycle fields the Learner writes per ADR-027:
--   status: 'generated' | 'pending_review' | 'promoted' | 'archived'
--   scope:  'user'      | 'shared'
--
-- The Learner writes status='generated', scope='user'. Auto-promotion to
-- cross_user_skills (and status='promoted') is deferred to P2.
--
-- Depends on: 026_generic_engine_v2.sql
-- Idempotent: yes (IF NOT EXISTS, ADD VALUE IF NOT EXISTS).
-- =============================================================================
-- ROLLBACK:
--   ALTER TABLE public.skill_library
--     DROP COLUMN IF EXISTS status,
--     DROP COLUMN IF EXISTS scope;
--   DROP TYPE IF EXISTS skill_status;
--   DROP TYPE IF EXISTS skill_scope;
-- =============================================================================

-- 1. Enums
DO $$ BEGIN
  CREATE TYPE skill_status AS ENUM (
    'generated',
    'pending_review',
    'promoted',
    'archived'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE skill_scope AS ENUM ('user', 'shared');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Add columns (default values backfill existing rows safely)
ALTER TABLE public.skill_library
  ADD COLUMN IF NOT EXISTS status skill_status NOT NULL DEFAULT 'generated',
  ADD COLUMN IF NOT EXISTS scope  skill_scope  NOT NULL DEFAULT 'user';

-- 3. Index for `GET /api/skills` filters
CREATE INDEX IF NOT EXISTS idx_skill_library_user_status
  ON public.skill_library (user_id, status);

COMMENT ON COLUMN public.skill_library.status IS
  'Wave C7: lifecycle. generated|pending_review|promoted|archived. Learner writes generated.';
COMMENT ON COLUMN public.skill_library.scope IS
  'Wave C7: user|shared. user for newly captured skills; shared after promotion.';
