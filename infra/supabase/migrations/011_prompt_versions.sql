-- =============================================================================
-- Migration 011 — prompt_versions
-- Depends on: schema.sql (base)
-- Prompt versioning table. Mirrors Langfuse prompt versioning but stored
-- locally for introspection, rollback, and offline use.
-- =============================================================================
-- ROLLBACK:
--   DROP TABLE IF EXISTS public.prompt_versions CASCADE;
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.prompt_versions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Logical prompt name (e.g. 'f07_discover', 'f08_draft', 'guardrail_check')
  prompt_name  text NOT NULL,
  -- Monotonically increasing integer within prompt_name
  version      integer NOT NULL,
  -- The full prompt text (may contain {{variable}} placeholders)
  content      text NOT NULL,
  -- Which Langfuse prompt ID this maps to (for sync)
  langfuse_id  text,
  -- Required input variable names (for validation)
  variables    jsonb NOT NULL DEFAULT '[]',
  -- Model / config hints
  model_hint   text,
  temperature  numeric(3,2),
  -- Who published this version (service admin, not end-user)
  published_by text,
  is_active    boolean NOT NULL DEFAULT false,
  notes        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT prompt_versions_unique UNIQUE (prompt_name, version)
);

COMMENT ON TABLE public.prompt_versions IS
  'Version history of all agent prompts. is_active=true marks the currently '
  'deployed version per prompt_name. Synced with Langfuse prompt registry.';

CREATE INDEX IF NOT EXISTS idx_prompt_versions_name_active
  ON public.prompt_versions(prompt_name, is_active);
CREATE INDEX IF NOT EXISTS idx_prompt_versions_langfuse
  ON public.prompt_versions(langfuse_id) WHERE langfuse_id IS NOT NULL;

-- ── RLS ───────────────────────────────────────────────────────────────────────
-- prompt_versions are read-only for end users; writes come from service role.
-- We still enable RLS but allow SELECT for all authenticated users.
ALTER TABLE public.prompt_versions ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "prompt_versions_read_all_authenticated"
    ON public.prompt_versions FOR SELECT
    USING (auth.role() = 'authenticated');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Service role bypasses RLS entirely (no explicit policy needed for service role).
