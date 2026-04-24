-- =============================================================================
-- Migration 007 — agent_memory_short + agent_memory_long (pgvector)
-- Depends on: 005_agent_runs.sql
-- ADR-005: Two-layer memory on Supabase pgvector.
-- =============================================================================
-- ROLLBACK:
--   DROP TABLE IF EXISTS public.agent_memory_long  CASCADE;
--   DROP TABLE IF EXISTS public.agent_memory_short CASCADE;
--   DROP TYPE IF EXISTS memory_kind;
--   DROP EXTENSION IF EXISTS vector;
-- =============================================================================

-- ── Enable pgvector extension ─────────────────────────────────────────────────
-- Requires pgvector to be available in your Postgres install.
-- On Supabase: enabled via Extensions UI or via supabase_admin role.
CREATE EXTENSION IF NOT EXISTS vector;

-- ── Enum: memory kinds ────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE memory_kind AS ENUM (
    'brand_voice',   -- brand/tone profile extracted from content
    'correction',    -- user manually corrected agent output
    'lesson',        -- agent inferred generalizable lesson from outcome
    'outcome',       -- record of what happened after an action
    'preference',    -- user preference (platform, style, schedule)
    'fact'           -- arbitrary factual note about the user or a target
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Table: agent_memory_short ─────────────────────────────────────────────────
-- Per-run, per-session working memory. Auto-purged after expires_at.
-- Agno's session message blob lives in agno_sessions.agno_agent_sessions;
-- this table stores our own structured short-term items (e.g., draft in progress).
CREATE TABLE IF NOT EXISTS public.agent_memory_short (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  run_id     uuid          REFERENCES public.agent_runs(id) ON DELETE CASCADE,
  key        text NOT NULL,
  value      jsonb NOT NULL DEFAULT '{}',
  expires_at timestamptz NOT NULL DEFAULT (now() + INTERVAL '24 hours'),
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.agent_memory_short IS
  'Per-run working memory. Auto-purged at expires_at via pg_cron.';

CREATE INDEX IF NOT EXISTS idx_mem_short_user_run   ON public.agent_memory_short(user_id, run_id);
CREATE INDEX IF NOT EXISTS idx_mem_short_expires_at ON public.agent_memory_short(expires_at);

-- ── Table: agent_memory_long ──────────────────────────────────────────────────
-- Long-term user-scoped memory with pgvector embeddings (768-dim, Gemini
-- embedding-001). Accessed both by tools/memory.py and Agno's MemoryDb adapter.
-- Soft-delete via deleted_at; hard-delete via Inngest 30-day cron.
CREATE TABLE IF NOT EXISTS public.agent_memory_long (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind        memory_kind NOT NULL,
  -- Human-readable summary (retrieved in prompts via semantic search)
  content     text NOT NULL,
  -- 768-dimensional embedding (Gemini embedding-001)
  embedding   vector(768),
  -- Structured metadata (platform, goal_id, source_run_id, etc.)
  meta        jsonb NOT NULL DEFAULT '{}',
  -- Source run that produced this memory
  source_run_id uuid REFERENCES public.agent_runs(id) ON DELETE SET NULL,
  -- Append-only; soft-delete only (GDPR "Forget me")
  deleted_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.agent_memory_long IS
  'Long-term user-scoped semantic memory. pgvector 768-dim embeddings for '
  'similarity retrieval. Soft-deleted per GDPR; hard-delete via Inngest cron.';

-- ── pgvector indexes ──────────────────────────────────────────────────────────
-- HNSW: fast approximate nearest-neighbour search (preferred for recall quality)
CREATE INDEX IF NOT EXISTS idx_mem_long_hnsw
  ON public.agent_memory_long
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- IVFFlat: complementary exact-ish search with smaller RAM footprint
-- (useful during early dataset sizes before HNSW is stable)
-- Lists = 100 is a reasonable default for < 1M rows.
CREATE INDEX IF NOT EXISTS idx_mem_long_ivfflat
  ON public.agent_memory_long
  USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);

CREATE INDEX IF NOT EXISTS idx_mem_long_user_kind   ON public.agent_memory_long(user_id, kind);
CREATE INDEX IF NOT EXISTS idx_mem_long_deleted      ON public.agent_memory_long(user_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_mem_long_source_run   ON public.agent_memory_long(source_run_id);

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE public.agent_memory_short ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_memory_long  ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "agent_memory_short_user_isolation"
    ON public.agent_memory_short FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "agent_memory_long_user_isolation"
    ON public.agent_memory_long FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── pg_cron: auto-purge short-term memory ─────────────────────────────────────
-- Uncomment after pg_cron extension is enabled on the Supabase project:
-- SELECT cron.schedule(
--   'purge-agent-memory-short',
--   '*/15 * * * *',
--   $$DELETE FROM public.agent_memory_short WHERE expires_at < now()$$
-- );
