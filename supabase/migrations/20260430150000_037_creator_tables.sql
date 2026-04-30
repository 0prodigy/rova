-- =============================================================================
-- Migration 037 — Creator product tables
--
-- Sibling product to Jobright. Backs the /creator surface:
--   • brand_voice_profiles  — onboarded voice/audience/cadence
--   • creator_posts         — drafted/scheduled/posted social posts
--   • brand_collabs         — sponsorship/collab pitch tracker
--   • platform_constraints  — public, real per-platform character/asset limits
--
-- ADR-031 (capability doctrine): every creator_posts row carries a
--   `copy_payload` JSON so a user can complete the goal copy-content-only
--   when no platform OAuth is connected.
--
-- Idempotent. RLS on user-scoped tables; platform_constraints is public.
-- =============================================================================

-- ── Enums ────────────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE public.creator_post_status AS ENUM (
    'draft', 'scheduled', 'posted', 'failed', 'archived'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.brand_collab_status AS ENUM (
    'drafted', 'sent', 'responded', 'negotiating', 'closed_won', 'closed_lost'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Table: brand_voice_profiles ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.brand_voice_profiles (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name                text NOT NULL,
  archetype           text,                              -- 'thought-leader'|'build-in-public'|'lifestyle'|'edutainment'|'custom'
  niches              text[] NOT NULL DEFAULT '{}',
  voice_attributes    jsonb,                             -- {tone, register, banned_phrases, signature_phrases, persona_examples}
  audience_archetype  text,                              -- 'ic-engineer','founder','ops-lead', etc.
  posting_cadence     jsonb,                             -- {linkedin:'3/week', x:'daily', ...}
  goals               jsonb,                             -- {weekly_followers:200, monthly_collabs:1}
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT brand_voice_profiles_user_name_uq UNIQUE (user_id, name)
);
CREATE INDEX IF NOT EXISTS idx_brand_voice_user_id ON public.brand_voice_profiles(user_id);

-- ── Table: creator_posts ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.creator_posts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  voice_profile_id  uuid REFERENCES public.brand_voice_profiles(id) ON DELETE SET NULL,
  platform          text NOT NULL,                      -- 'linkedin'|'x'|'instagram'|'tiktok'|'threads'|'youtube'|'bluesky'|'reddit'
  body              text NOT NULL,
  hashtags          text[] NOT NULL DEFAULT '{}',
  media_assets      jsonb NOT NULL DEFAULT '[]'::jsonb, -- [{type,url,prompt,provider}]
  status            public.creator_post_status NOT NULL DEFAULT 'draft',
  scheduled_for     timestamptz,
  posted_at         timestamptz,
  external_post_id  text,
  external_post_url text,
  metrics           jsonb,                              -- {likes, comments, shares, reach}
  copy_payload      jsonb,                              -- ADR-031 universal fallback
  source_run_id     uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_creator_posts_user_id     ON public.creator_posts(user_id);
CREATE INDEX IF NOT EXISTS idx_creator_posts_user_status ON public.creator_posts(user_id, status);
CREATE INDEX IF NOT EXISTS idx_creator_posts_scheduled   ON public.creator_posts(user_id, scheduled_for)
  WHERE status = 'scheduled';

-- ── Table: brand_collabs ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.brand_collabs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  brand_name          text NOT NULL,
  brand_url           text,
  contact_name        text,
  contact_email       text,
  pitch_status        public.brand_collab_status NOT NULL DEFAULT 'drafted',
  proposed_terms      jsonb,                            -- {scope, deliverables, fee_usd, exclusivity}
  agreed_terms        jsonb,
  pitch_thread        jsonb NOT NULL DEFAULT '[]'::jsonb,
  next_action_due_at  timestamptz,
  source_run_id       uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_brand_collabs_user_id ON public.brand_collabs(user_id);
CREATE INDEX IF NOT EXISTS idx_brand_collabs_status  ON public.brand_collabs(user_id, pitch_status);

-- ── Table: platform_constraints (public lookup) ─────────────────────────
-- Real public values; sources cited inline. Last verified 2026-04 pre-release.
--
-- Sources:
--   linkedin: https://www.linkedin.com/help/linkedin/answer/a521928
--             (post body 3000 char limit; 30 hashtags is unenforced soft cap)
--   x:        https://help.x.com/en/using-x/x-features (Premium: 25k; non-premium 280)
--             We use 280 as the addressable surface for the composer preview.
--   instagram: https://help.instagram.com/703837399216285 (caption 2200, 30 hashtags)
--   tiktok:   https://support.tiktok.com/en/business-and-creator/creator-tools
--             (caption 2200; ~5–8 effective hashtags; 287 MB MP4 cap on web upload)
--   threads:  https://help.instagram.com/793791514986989 (post 500 chars)
--   youtube:  https://support.google.com/youtube/answer/57404
--             (description 5000; "Shorts" title 100; we use description as caption_max)
--   bluesky:  https://bsky.app — 300 grapheme post limit
--   reddit:   https://support.reddithelp.com — title 300 chars; body 40k chars
--             We expose body as caption_max for the composer.
CREATE TABLE IF NOT EXISTS public.platform_constraints (
  platform            text PRIMARY KEY,
  caption_max         int  NOT NULL,
  hashtag_max         int  NOT NULL DEFAULT 0,
  media_aspect_ratios text[] NOT NULL DEFAULT '{}',
  media_max_size_mb   int,
  rate_limit_per_day  int
);

INSERT INTO public.platform_constraints
  (platform,    caption_max, hashtag_max, media_aspect_ratios,                media_max_size_mb, rate_limit_per_day)
VALUES
  ('linkedin',  3000,        30,          ARRAY['1.91:1','1:1','4:5'],        200,               25),
  ('x',         280,         10,          ARRAY['16:9','1:1','4:5'],          512,               300),
  ('instagram', 2200,        30,          ARRAY['1:1','4:5','1.91:1','9:16'], 100,               25),
  ('tiktok',    2200,         8,          ARRAY['9:16','1:1'],                287,               10),
  ('threads',   500,          0,          ARRAY['1:1','4:5','1.91:1'],        100,               25),
  ('youtube',   5000,        15,          ARRAY['16:9','9:16'],               256000,             6),
  ('bluesky',   300,          5,          ARRAY['1:1','16:9'],                100,               300),
  ('reddit',    40000,        0,          ARRAY['1:1','16:9'],                100,               25)
ON CONFLICT (platform) DO UPDATE SET
  caption_max         = EXCLUDED.caption_max,
  hashtag_max         = EXCLUDED.hashtag_max,
  media_aspect_ratios = EXCLUDED.media_aspect_ratios,
  media_max_size_mb   = EXCLUDED.media_max_size_mb,
  rate_limit_per_day  = EXCLUDED.rate_limit_per_day;

-- ── RLS ──────────────────────────────────────────────────────────────────
ALTER TABLE public.brand_voice_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_posts        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brand_collabs        ENABLE ROW LEVEL SECURITY;
-- platform_constraints is intentionally PUBLIC; no RLS.

DO $$ BEGIN
  CREATE POLICY "brand_voice_profiles_owner" ON public.brand_voice_profiles
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "creator_posts_owner" ON public.creator_posts
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "brand_collabs_owner" ON public.brand_collabs
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- platform_constraints: read-only SELECT for everyone (anon + authed)
GRANT SELECT ON public.platform_constraints TO anon, authenticated;

-- ── updated_at autotouch (matches 033 convention) ───────────────────────
DO $$ BEGIN
  CREATE OR REPLACE FUNCTION public.creator_touch_updated_at()
  RETURNS trigger LANGUAGE plpgsql AS $body$
  BEGIN
    NEW.updated_at := now();
    RETURN NEW;
  END
  $body$;
EXCEPTION WHEN others THEN NULL; END $$;

DO $$ BEGIN
  DROP TRIGGER IF EXISTS trg_brand_voice_profiles_updated_at ON public.brand_voice_profiles;
  CREATE TRIGGER trg_brand_voice_profiles_updated_at
    BEFORE UPDATE ON public.brand_voice_profiles
    FOR EACH ROW EXECUTE FUNCTION public.creator_touch_updated_at();
EXCEPTION WHEN others THEN NULL; END $$;

DO $$ BEGIN
  DROP TRIGGER IF EXISTS trg_creator_posts_updated_at ON public.creator_posts;
  CREATE TRIGGER trg_creator_posts_updated_at
    BEFORE UPDATE ON public.creator_posts
    FOR EACH ROW EXECUTE FUNCTION public.creator_touch_updated_at();
EXCEPTION WHEN others THEN NULL; END $$;

DO $$ BEGIN
  DROP TRIGGER IF EXISTS trg_brand_collabs_updated_at ON public.brand_collabs;
  CREATE TRIGGER trg_brand_collabs_updated_at
    BEFORE UPDATE ON public.brand_collabs
    FOR EACH ROW EXECUTE FUNCTION public.creator_touch_updated_at();
EXCEPTION WHEN others THEN NULL; END $$;

-- =============================================================================
-- End migration 037
-- =============================================================================
