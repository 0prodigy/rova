-- =============================================================================
-- Migration 022 — media_assets (on-demand media generation)
-- Depends on: 005_agent_runs.sql, 008_approval_queue.sql, 009_usage_events.sql
-- -----------------------------------------------------------------------------
-- Ticket: T-W5-03a — Image + GIF generation (on-demand)
--
-- Stores user-generated media assets (images, GIFs, videos) produced via
-- fal.ai. Assets are streamed to Supabase Storage bucket `rova-media`
-- (created manually — see NOTE below).
--
-- Lifecycle: pending -> generating -> ready | failed | deleted.
--
-- The `kind` enum includes `gif` and `video` even though Wave 5 ships image
-- only (per ADR-011). Wave 6 (T-W5-03b) decides whether to ship GIF.
--
-- NOTE — Supabase Storage bucket (manual step):
--   Bucket name:  rova-media
--   Public:       false  (all reads via 24h signed URLs)
--   File size:    25 MB cap
--   MIME types:   image/png, image/jpeg, image/webp, image/gif, video/mp4
--   RLS:          service-role writes; authenticated users read own files
--                 via signed URLs only (no direct public links).
-- =============================================================================
-- ROLLBACK:
--   DROP TABLE IF EXISTS public.media_assets CASCADE;
--   DROP TYPE  IF EXISTS media_status;
--   DROP TYPE  IF EXISTS media_kind;
--   -- usage_category enum value 'media_generation' is not removable in Postgres
--   -- without rewriting the enum; leave it.
-- =============================================================================

-- ── Enum: media kind ─────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE media_kind AS ENUM ('image', 'gif', 'video');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Enum: media status ───────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE media_status AS ENUM (
    'pending',     -- DB row inserted; fal.ai call not yet made
    'generating',  -- fal.ai call in flight
    'ready',       -- asset downloaded + stored; signed URL issued
    'failed',      -- vendor error or storage error; see error_message
    'deleted'      -- soft-deleted by user
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Extend usage_category enum for billing ───────────────────────────────────
DO $$ BEGIN ALTER TYPE usage_category ADD VALUE IF NOT EXISTS 'media_generation';
EXCEPTION WHEN others THEN NULL; END $$;

-- ── Table: media_assets ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.media_assets (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid NOT NULL REFERENCES public.profiles(id)       ON DELETE CASCADE,
  run_id                uuid          REFERENCES public.agent_runs(id)     ON DELETE SET NULL,
  approval_id           uuid          REFERENCES public.approval_queue(id) ON DELETE SET NULL,
  -- Classification + status
  kind                  media_kind   NOT NULL,
  status                media_status NOT NULL DEFAULT 'pending',
  -- Generation inputs
  prompt                text NOT NULL CHECK (char_length(prompt) <= 2000),
  negative_prompt       text,
  model                 text NOT NULL,           -- e.g. 'fal-ai/flux/schnell'
  vendor                text NOT NULL DEFAULT 'fal.ai',
  -- Storage (populated on success)
  storage_path          text,                    -- e.g. '{user_id}/{asset_id}.png'
  signed_url            text,                    -- last-issued 24h signed URL
  signed_url_expires_at timestamptz,
  -- Asset properties
  width                 integer,
  height                integer,
  duration_ms           integer,                 -- gif/video only
  -- Cost + idempotency + error
  cost_usd              numeric(10,6) NOT NULL DEFAULT 0,
  fal_request_id        text,                    -- from fal.ai queue result
  error_message         text,
  -- Freeform
  metadata              jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Timestamps
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  completed_at          timestamptz
);

COMMENT ON TABLE public.media_assets IS
  'User-generated media (images, GIFs, videos). Files live in Supabase '
  'Storage bucket rova-media; this table tracks metadata + cost.';

-- ── Indexes ──────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_media_assets_user_kind
  ON public.media_assets(user_id, kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_assets_user_created
  ON public.media_assets(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_assets_run_id
  ON public.media_assets(run_id);
CREATE INDEX IF NOT EXISTS idx_media_assets_approval_id
  ON public.media_assets(approval_id);
CREATE INDEX IF NOT EXISTS idx_media_assets_status
  ON public.media_assets(status);

-- ── RLS: per-user isolation ──────────────────────────────────────────────────
ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "media_assets_select_own"
    ON public.media_assets FOR SELECT
    USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "media_assets_insert_own"
    ON public.media_assets FOR INSERT
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "media_assets_update_own"
    ON public.media_assets FOR UPDATE
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "media_assets_delete_own"
    ON public.media_assets FOR DELETE
    USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── updated_at trigger ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.media_assets_touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_media_assets_updated_at ON public.media_assets;
CREATE TRIGGER trg_media_assets_updated_at
  BEFORE UPDATE ON public.media_assets
  FOR EACH ROW
  EXECUTE FUNCTION public.media_assets_touch_updated_at();
