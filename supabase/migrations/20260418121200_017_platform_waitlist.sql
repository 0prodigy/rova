-- Migration 017: platform_waitlist
-- Requested by Implementer-13 (accounts grid). Users can register interest in
-- coming-soon platform tiles. `POST /api/platforms/waitlist` upserts here.
--
-- Rollback:
--   DROP POLICY IF EXISTS "Users can manage their own waitlist entries" ON platform_waitlist;
--   DROP TABLE IF EXISTS platform_waitlist;

CREATE TABLE IF NOT EXISTS platform_waitlist (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform    text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, platform)
);

CREATE INDEX IF NOT EXISTS idx_platform_waitlist_platform ON platform_waitlist (platform);
CREATE INDEX IF NOT EXISTS idx_platform_waitlist_user ON platform_waitlist (user_id);

ALTER TABLE platform_waitlist ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage their own waitlist entries" ON platform_waitlist;
CREATE POLICY "Users can manage their own waitlist entries"
  ON platform_waitlist
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

COMMENT ON TABLE platform_waitlist IS
  'Users registering interest in social platforms not yet supported by Rova (the 12 coming-soon tiles).';
