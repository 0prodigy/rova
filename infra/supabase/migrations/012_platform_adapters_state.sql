-- =============================================================================
-- Migration 012 — platform_adapter_state + social_accounts extension
-- Depends on: schema.sql (base), 001–004, 005_agent_runs.sql
-- ADR-006: Provider-pluggable capability registry. One row per (user, platform,
-- provider) triple, tracking rate-limit windows, quota, health.
-- Also adds provider_overrides jsonb to social_accounts per ADR-006.
-- =============================================================================
-- ROLLBACK:
--   DROP TABLE IF EXISTS public.platform_adapter_state CASCADE;
--   ALTER TABLE public.social_accounts DROP COLUMN IF EXISTS provider_overrides;
--   ALTER TABLE public.social_accounts DROP COLUMN IF EXISTS zernio_account_id;
--   ALTER TABLE public.social_accounts DROP COLUMN IF EXISTS platform_user_id;
-- =============================================================================

-- ── Extend platform_type to include all 14 supported platforms ─────────────────
-- (Values already added in 002 for instagram/facebook; add the remaining here)
DO $$ BEGIN ALTER TYPE platform_type ADD VALUE IF NOT EXISTS 'linkedin';    EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN ALTER TYPE platform_type ADD VALUE IF NOT EXISTS 'youtube';     EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN ALTER TYPE platform_type ADD VALUE IF NOT EXISTS 'tiktok';      EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN ALTER TYPE platform_type ADD VALUE IF NOT EXISTS 'pinterest';   EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN ALTER TYPE platform_type ADD VALUE IF NOT EXISTS 'reddit';      EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN ALTER TYPE platform_type ADD VALUE IF NOT EXISTS 'mastodon';    EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN ALTER TYPE platform_type ADD VALUE IF NOT EXISTS 'snapchat';    EXCEPTION WHEN others THEN NULL; END $$;
DO $$ BEGIN ALTER TYPE platform_type ADD VALUE IF NOT EXISTS 'whatsapp';    EXCEPTION WHEN others THEN NULL; END $$;

-- ── Add provider_overrides to social_accounts (ADR-006) ───────────────────────
-- Allows per-account provider overrides: { "analytics": "meta_graph", "posts": "zernio" }
ALTER TABLE public.social_accounts
  ADD COLUMN IF NOT EXISTS provider_overrides jsonb NOT NULL DEFAULT '{}';

-- Additional social_accounts columns useful for adapter layer
ALTER TABLE public.social_accounts
  ADD COLUMN IF NOT EXISTS zernio_account_id text,
  ADD COLUMN IF NOT EXISTS platform_user_id  text;

COMMENT ON COLUMN public.social_accounts.provider_overrides IS
  'Per-account capability→provider override map. Overrides the global registry '
  'in PROVIDER_REGISTRY. E.g. {"analytics": "meta_graph"}.';

-- ── Table: platform_adapter_state ─────────────────────────────────────────────
-- One row per (user_id, platform, provider). Tracks rate-limit windows,
-- health status, and cumulative quota usage.
CREATE TABLE IF NOT EXISTS public.platform_adapter_state (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- Platform this state covers (e.g. 'linkedin')
  platform        platform_type NOT NULL,
  -- Provider serving this capability (e.g. 'zernio', 'meta_graph', 'custom_scraper')
  provider        text NOT NULL,
  -- Capability this state covers (e.g. 'analytics', 'posts')
  capability      text NOT NULL,
  -- 'healthy' | 'degraded' | 'unavailable'
  health          text NOT NULL DEFAULT 'healthy'
    CHECK (health IN ('healthy', 'degraded', 'unavailable')),
  -- Rate limit window (resets at rate_limit_reset_at)
  rate_limit_remaining  integer,
  rate_limit_reset_at   timestamptz,
  -- Cumulative calls this billing day
  calls_today     integer NOT NULL DEFAULT 0,
  -- Cumulative calls this calendar month
  calls_month     integer NOT NULL DEFAULT 0,
  -- Last time any call was made via this provider
  last_called_at  timestamptz,
  -- Last error, if any (for UI + alerting)
  last_error      text,
  -- Arbitrary provider-specific state (OAuth tokens, cursors, etc.)
  extra           jsonb NOT NULL DEFAULT '{}',
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_adapter_state_unique UNIQUE (user_id, platform, provider, capability)
);

COMMENT ON TABLE public.platform_adapter_state IS
  'Rate-limit + health state per (user, platform, provider, capability) triple. '
  'Updated by the adapter wrapper on each call. Used for backoff and capability '
  'degradation detection per ADR-006.';

CREATE INDEX IF NOT EXISTS idx_adapter_state_user_platform
  ON public.platform_adapter_state(user_id, platform);
CREATE INDEX IF NOT EXISTS idx_adapter_state_health
  ON public.platform_adapter_state(health) WHERE health != 'healthy';
CREATE INDEX IF NOT EXISTS idx_adapter_state_reset
  ON public.platform_adapter_state(rate_limit_reset_at) WHERE rate_limit_reset_at IS NOT NULL;

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE public.platform_adapter_state ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "platform_adapter_state_user_isolation"
    ON public.platform_adapter_state FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
