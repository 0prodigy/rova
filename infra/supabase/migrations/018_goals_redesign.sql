-- 018_goals_redesign.sql
-- Extend goals table for platform-flexible, metric-tracked, editable goals.
-- Safe to run multiple times (IF NOT EXISTS / idempotent).

-- 1. Add new enum values to goal_type
DO $$ BEGIN
  ALTER TYPE goal_type ADD VALUE IF NOT EXISTS 'generate_leads';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TYPE goal_type ADD VALUE IF NOT EXISTS 'brand_awareness';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TYPE goal_type ADD VALUE IF NOT EXISTS 'get_interviews';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TYPE goal_type ADD VALUE IF NOT EXISTS 'land_collabs';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TYPE goal_type ADD VALUE IF NOT EXISTS 'user_defined';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 2. Add new columns to goals table
ALTER TABLE goals ADD COLUMN IF NOT EXISTS platform         text;
ALTER TABLE goals ADD COLUMN IF NOT EXISTS platforms        text[] NOT NULL DEFAULT '{}';
ALTER TABLE goals ADD COLUMN IF NOT EXISTS metric_name      text;
ALTER TABLE goals ADD COLUMN IF NOT EXISTS target_value     numeric;
ALTER TABLE goals ADD COLUMN IF NOT EXISTS current_value    numeric NOT NULL DEFAULT 0;
ALTER TABLE goals ADD COLUMN IF NOT EXISTS deadline         timestamptz;
ALTER TABLE goals ADD COLUMN IF NOT EXISTS config           jsonb NOT NULL DEFAULT '{}';
ALTER TABLE goals ADD COLUMN IF NOT EXISTS status           text NOT NULL DEFAULT 'active';
ALTER TABLE goals ADD COLUMN IF NOT EXISTS custom_title     text;
ALTER TABLE goals ADD COLUMN IF NOT EXISTS target_timeframe text;
ALTER TABLE goals ADD COLUMN IF NOT EXISTS updated_at       timestamptz NOT NULL DEFAULT now();

-- 3. Backfill: sync is_active -> status for existing rows
UPDATE goals SET status = 'active'   WHERE is_active = true  AND status = 'active';
UPDATE goals SET status = 'archived' WHERE is_active = false AND status = 'active';

-- 4. Index for common queries
CREATE INDEX IF NOT EXISTS idx_goals_user_status ON goals(user_id, status);

-- 5. Add check constraint for status values
DO $$ BEGIN
  ALTER TABLE goals ADD CONSTRAINT goals_status_check
    CHECK (status IN ('active', 'paused', 'completed', 'archived'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
