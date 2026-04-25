-- =============================================================================
-- Migration 027 — Widen agent_memory_long to 1536-dim + add 'observation' kind
-- Wave: P1-B4 (Memory tools)
-- Depends on: 007_agent_memory.sql, 026_generic_engine_v2.sql
-- =============================================================================
-- Context:
--   Migration 007 created agent_memory_long.embedding as vector(768) using
--   Gemini text-embedding-004. Migration 026 created skill_library and
--   cross_user_skills with vector(1536) for text-embedding-3-small.
--
--   B4 unifies the embedding model to text-embedding-3-small (1536-dim) across
--   all memory tables. This migration:
--     1. Adds 'observation' to the memory_kind enum (B4 MemoryWriteTool default)
--     2. Drops the 768-dim HNSW + IVFFlat indexes on agent_memory_long
--     3. Widens agent_memory_long.embedding from vector(768) to vector(1536)
--        NOTE: This sets all existing embedding values to NULL — re-embedding
--        is required for any existing rows. In local dev (empty tables) this
--        is a no-op. In production, run the re-embed Inngest job before queries.
--     4. Rebuilds HNSW index for 1536-dim cosine search
-- =============================================================================
-- ROLLBACK:
--   -- (Re-embedding would be required to restore 768-dim values)
--   ALTER TABLE public.agent_memory_long ALTER COLUMN embedding TYPE vector(768)
--     USING NULL::vector(768);
--   DROP INDEX IF EXISTS idx_mem_long_hnsw_1536;
--   DROP INDEX IF EXISTS idx_mem_long_ivfflat_1536;
--   CREATE INDEX idx_mem_long_hnsw ON public.agent_memory_long
--     USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64);
--   CREATE INDEX idx_mem_long_ivfflat ON public.agent_memory_long
--     USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
-- =============================================================================

-- ── 1. Add 'observation' to memory_kind enum ─────────────────────────────────
-- Used by MemoryWriteTool (B4) as the default kind value.
-- Existing enum values: brand_voice, correction, lesson, outcome, preference, fact
DO $$ BEGIN
  ALTER TYPE memory_kind ADD VALUE IF NOT EXISTS 'observation';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 2. Drop existing vector indexes on agent_memory_long ─────────────────────
-- These index 768-dim vectors; they are invalid after the column is widened.
DROP INDEX IF EXISTS idx_mem_long_hnsw;
DROP INDEX IF EXISTS idx_mem_long_ivfflat;

-- ── 3. Widen agent_memory_long.embedding to vector(1536) ─────────────────────
-- USING NULL casts existing values to NULL (they cannot be resized in-place).
-- Re-embed existing rows via the Inngest re-embed job after migration.
ALTER TABLE public.agent_memory_long
  ALTER COLUMN embedding TYPE vector(1536)
  USING NULL::vector(1536);

COMMENT ON COLUMN public.agent_memory_long.embedding IS
  '1536-dimensional embedding (text-embedding-3-small). '
  'Widened from 768-dim (Gemini text-embedding-004) in migration 027. '
  'Existing rows have NULL embeddings until re-embed job runs.';

-- ── 4. Rebuild vector indexes for 1536-dim ───────────────────────────────────
-- HNSW: fast approximate nearest-neighbour (preferred for recall quality)
CREATE INDEX IF NOT EXISTS idx_mem_long_hnsw_1536
  ON public.agent_memory_long
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- IVFFlat: complementary search; lists=100 for < 1M rows
CREATE INDEX IF NOT EXISTS idx_mem_long_ivfflat_1536
  ON public.agent_memory_long
  USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);

COMMENT ON TABLE public.agent_memory_long IS
  'Long-term user-scoped semantic memory. pgvector 1536-dim embeddings '
  '(text-embedding-3-small) for similarity retrieval. '
  'Widened from 768-dim in migration 027. Soft-deleted per GDPR; '
  'hard-delete via Inngest cron.';
