-- =============================================================================
-- Migration 009 — usage_events + usage_monthly materialized view
-- Depends on: 005_agent_runs.sql
-- Every LLM call, embedding, tool invocation logged here for cost tracking,
-- billing, and tier enforcement.
-- =============================================================================
-- ROLLBACK:
--   DROP MATERIALIZED VIEW IF EXISTS public.usage_monthly;
--   DROP TABLE IF EXISTS public.usage_events CASCADE;
--   DROP TYPE IF EXISTS usage_category;
-- =============================================================================

-- ── Enum: usage categories ────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE usage_category AS ENUM (
    'llm_prompt',       -- tokens sent to LLM
    'llm_completion',   -- tokens received from LLM
    'tavily',           -- Tavily web search calls
    'firecrawl',        -- Firecrawl scrape calls
    'zernio_call',      -- Zernio REST API calls (posting/connecting)
    'embedding',        -- embedding API calls (Gemini embedding-001)
    'meta_graph_call',  -- direct Meta Graph API calls (Instagram/Facebook analytics)
    'scraper_call'      -- custom scraper calls (LinkedIn analytics provider)
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Table: usage_events ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.usage_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  run_id       uuid          REFERENCES public.agent_runs(id) ON DELETE SET NULL,
  category     usage_category NOT NULL,
  -- Model name / vendor / endpoint (e.g. 'gemini-2.0-flash', 'tavily/search')
  model        text,
  -- Prompt tokens for LLM calls; units for other categories
  units        integer NOT NULL DEFAULT 0,
  -- USD cost estimate
  cost_usd     numeric(10,6) NOT NULL DEFAULT 0,
  -- Flexible metadata: { cost_tier, provider, platform, endpoint, ... }
  meta         jsonb NOT NULL DEFAULT '{}',
  occurred_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.usage_events IS
  'Append-only event log of every billable or quota-relevant action. '
  'Retained 180 days then purged. Cost tracking per PRINCIPLES §2.';

CREATE INDEX IF NOT EXISTS idx_usage_events_user_id    ON public.usage_events(user_id);
CREATE INDEX IF NOT EXISTS idx_usage_events_run_id     ON public.usage_events(run_id);
CREATE INDEX IF NOT EXISTS idx_usage_events_category   ON public.usage_events(category);
CREATE INDEX IF NOT EXISTS idx_usage_events_occurred   ON public.usage_events(occurred_at DESC);
-- Efficient monthly roll-up queries. `date_trunc(text, timestamptz)` is not
-- IMMUTABLE (timezone-dependent); use the timestamp overload by casting first,
-- which IS immutable.
CREATE INDEX IF NOT EXISTS idx_usage_events_month
  ON public.usage_events(user_id, date_trunc('month', (occurred_at AT TIME ZONE 'UTC')));

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE public.usage_events ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "usage_events_user_isolation"
    ON public.usage_events FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Materialized view: usage_monthly ─────────────────────────────────────────
-- Pre-aggregated monthly stats per user + category.
-- Refreshed by pg_cron or after INSERT via Inngest trigger.
CREATE MATERIALIZED VIEW IF NOT EXISTS public.usage_monthly AS
SELECT
  user_id,
  date_trunc('month', occurred_at)::date AS month,
  category,
  count(*)                               AS event_count,
  sum(units)                             AS total_units,
  sum(cost_usd)                          AS total_cost_usd
FROM public.usage_events
GROUP BY 1, 2, 3;

CREATE UNIQUE INDEX IF NOT EXISTS idx_usage_monthly_pk
  ON public.usage_monthly(user_id, month, category);

-- ── pg_cron: refresh materialized view + retention purge ─────────────────────
-- Uncomment after pg_cron is enabled:
-- SELECT cron.schedule(
--   'refresh-usage-monthly',
--   '5 0 * * *',
--   $$REFRESH MATERIALIZED VIEW CONCURRENTLY public.usage_monthly$$
-- );
-- SELECT cron.schedule(
--   'prune-usage-events',
--   '0 4 * * *',
--   $$DELETE FROM public.usage_events WHERE occurred_at < now() - INTERVAL '180 days'$$
-- );
