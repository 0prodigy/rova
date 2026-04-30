-- =============================================================================
-- Migration 035 — pattern_bank (reusable knowledge for both products)
-- Wave: P1.5 (CORE)
-- Depends on: 001_baseline_schema.sql (profiles), 007_agent_memory.sql (pgvector)
-- =============================================================================
-- Generic table for "reusable knowledge" — STAR stories (career),
-- content swipe-file (creator), negotiation scripts, collab pitches.
-- One schema, multi-product, scoped per user.
--
-- Embedding dim is 1536 to match skill_library/cross_user_skills (migration 026)
-- and target text-embedding-3-small via the LiteLLM proxy.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.pattern_bank (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  product        text NOT NULL CHECK (product IN ('career', 'creator')),
  pattern_type   text NOT NULL,
    -- 'star_story' | 'swipe_post' | 'collab_pitch' | 'negotiation_script' | 'cover_letter_block' | ...
  title          text NOT NULL,
  body           jsonb NOT NULL,            -- structured per pattern_type
  tags           text[] NOT NULL DEFAULT '{}',
  source_url     text,
  source_run_id  uuid REFERENCES public.agent_runs(id) ON DELETE SET NULL,
  use_count      int NOT NULL DEFAULT 0,
  last_used_at   timestamptz,
  embedding      vector(1536),              -- text-embedding-3-small via LiteLLM
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.pattern_bank IS
  'Reusable knowledge per user (STAR stories, swipe-file posts, collab pitches, '
  'negotiation scripts). One schema serves both products via (product, pattern_type).';

COMMENT ON COLUMN public.pattern_bank.embedding IS
  'vector(1536) — populate via text-embedding-3-small through LiteLLM /v1/embeddings.';

-- ── pgvector indexes ─────────────────────────────────────────────────────────
-- IVFFlat per the brief; lists=100 is the standard default until row count > 1M.
CREATE INDEX IF NOT EXISTS idx_pattern_bank_ivfflat
  ON public.pattern_bank
  USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);

CREATE INDEX IF NOT EXISTS idx_pattern_bank_user_product
  ON public.pattern_bank(user_id, product);
CREATE INDEX IF NOT EXISTS idx_pattern_bank_user_type
  ON public.pattern_bank(user_id, pattern_type);
CREATE INDEX IF NOT EXISTS idx_pattern_bank_tags
  ON public.pattern_bank USING gin (tags);

-- ── updated_at trigger ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pattern_bank_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pattern_bank_touch_updated_at ON public.pattern_bank;
CREATE TRIGGER trg_pattern_bank_touch_updated_at
  BEFORE UPDATE ON public.pattern_bank
  FOR EACH ROW
  EXECUTE FUNCTION public.pattern_bank_touch_updated_at();

-- ── RLS ──────────────────────────────────────────────────────────────────────
ALTER TABLE public.pattern_bank ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "pattern_bank_owner" ON public.pattern_bank
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

GRANT ALL ON public.pattern_bank TO service_role;

-- ── RPC: pattern_bank_match ──────────────────────────────────────────────────
-- Cosine-similarity search filtered by user_id (and optionally product).
-- Used by app/src/lib/pattern-bank/index.ts → searchPatterns().
CREATE OR REPLACE FUNCTION public.pattern_bank_match(
  query_embedding  vector(1536),
  match_user_id    uuid,
  match_product    text DEFAULT NULL,
  match_count      int  DEFAULT 5
)
RETURNS TABLE (
  id            uuid,
  product       text,
  pattern_type  text,
  title         text,
  body          jsonb,
  tags          text[],
  use_count     int,
  similarity    real
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    pb.id,
    pb.product,
    pb.pattern_type,
    pb.title,
    pb.body,
    pb.tags,
    pb.use_count,
    1 - (pb.embedding <=> query_embedding) AS similarity
  FROM public.pattern_bank pb
  WHERE pb.user_id = match_user_id
    AND pb.embedding IS NOT NULL
    AND (match_product IS NULL OR pb.product = match_product)
  ORDER BY pb.embedding <=> query_embedding
  LIMIT match_count;
$$;

COMMENT ON FUNCTION public.pattern_bank_match IS
  'Cosine similarity search over pattern_bank for a single user. '
  'Pass NULL match_product to search across both products.';

-- =============================================================================
-- End migration 035
-- =============================================================================
