-- =============================================================================
-- Migration 002 — social_accounts + platform_type enum
-- =============================================================================

-- ── Enum: supported platforms ────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE platform_type AS ENUM (
    'instagram',
    'facebook'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Table: social_accounts ──────────────────────────────────────────────
-- One row per (user, platform) pair. Linked account auth data.
CREATE TABLE IF NOT EXISTS public.social_accounts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  platform        platform_type NOT NULL,
  -- Platform-native account handle / username
  account_handle  text NOT NULL,
  -- Access token / auth secret (encrypted in transit, at-rest per ADR-024)
  access_token    text,
  -- Refresh token (if applicable)
  refresh_token   text,
  -- Token expiry
  token_expires_at timestamptz,
  -- Metadata blob (platform-specific data: bio, followers, etc.)
  metadata        jsonb NOT NULL DEFAULT '{}',
  -- Connection status: active, revoked, expired
  status          text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked', 'expired')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT social_accounts_user_platform_unique UNIQUE (user_id, platform)
);

COMMENT ON TABLE public.social_accounts IS
  'Social media account credentials + metadata. One per (user, platform) pair.';

CREATE INDEX IF NOT EXISTS idx_social_accounts_user_id    ON public.social_accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_social_accounts_platform   ON public.social_accounts(platform);
CREATE INDEX IF NOT EXISTS idx_social_accounts_status     ON public.social_accounts(status);

-- ── RLS ───────────────────────────────────────────────────────────────────
ALTER TABLE public.social_accounts ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "social_accounts_user_isolation"
    ON public.social_accounts FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
