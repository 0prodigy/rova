-- Migration: Add insights columns to social_accounts
-- Run this in the Supabase SQL Editor

ALTER TABLE social_accounts
  ADD COLUMN IF NOT EXISTS insights_data jsonb,
  ADD COLUMN IF NOT EXISTS insights_fetched_at timestamptz,
  ADD COLUMN IF NOT EXISTS insights_status text DEFAULT 'pending';
