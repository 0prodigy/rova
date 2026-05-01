-- products/seo-auditor — migration 001_init
-- Creates the ext_seo_auditor schema plus audit + page tables.
-- Slice 0b: backing storage for the site-crawl skill.

CREATE SCHEMA IF NOT EXISTS ext_seo_auditor;

CREATE TABLE IF NOT EXISTS ext_seo_auditor.audits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  start_url text NOT NULL,
  max_pages int NOT NULL,
  status text NOT NULL,           -- running | done | failed
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  error text
);

CREATE TABLE IF NOT EXISTS ext_seo_auditor.pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audit_id uuid NOT NULL REFERENCES ext_seo_auditor.audits(id) ON DELETE CASCADE,
  url text NOT NULL,
  status_code int,
  title text,
  meta_description text,
  h1 text,
  word_count int,
  markdown text,
  fetched_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_pages_audit_id ON ext_seo_auditor.pages(audit_id);
