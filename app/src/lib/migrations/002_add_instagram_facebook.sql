-- Migration: Add instagram and facebook to platform_type enum
-- Run this in the Supabase SQL Editor

ALTER TYPE platform_type ADD VALUE IF NOT EXISTS 'instagram';
ALTER TYPE platform_type ADD VALUE IF NOT EXISTS 'facebook';
