-- Migration 004: Add per-user Zernio API key to profiles
-- Each user stores their own Zernio API key for managing social accounts.

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS zernio_api_key text;

COMMENT ON COLUMN profiles.zernio_api_key IS 'User''s personal Zernio API key for social media management';
