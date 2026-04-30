-- =============================================================================
-- Migration 002 — Realtime publication wiring (Wave 1 follow-up)
-- =============================================================================
-- The shared RunDetail component (§4.6) subscribes to supabase_realtime
-- postgres_changes for `agent_runs` (UPDATE) and `agent_observations`
-- (INSERT) per-run. Without these in the publication, the live status strip
-- and step log never update.
--
-- REPLICA IDENTITY FULL on agent_runs: the UI relies on `payload.new`
-- carrying every column we read (current_node, current_thought,
-- last_heartbeat_at, blocked_reason, wait_reason, …). Default replica
-- identity only ships PK columns; FULL gives us the whole row.
--
-- agent_observations is INSERT-only from the UI's POV, so default replica
-- identity is fine — but we set FULL for symmetry/debugging.
--
-- operator_alerts is added to the publication so a future audit dashboard
-- can subscribe; not required for Wave 1 per se, but cheap.
-- =============================================================================

-- ── Add tables to the supabase_realtime publication (idempotent) ──────────
DO $$
DECLARE
  t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'agent_runs',
    'agent_observations',
    'operator_alerts'
  ])
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = t
    ) THEN
      EXECUTE format(
        'ALTER PUBLICATION supabase_realtime ADD TABLE public.%I',
        t
      );
    END IF;
  END LOOP;
END $$;

-- ── REPLICA IDENTITY FULL so payload.new carries every column we render ──
ALTER TABLE public.agent_runs REPLICA IDENTITY FULL;
ALTER TABLE public.agent_observations REPLICA IDENTITY FULL;

-- ── search_path for the LangGraph Postgres checkpointer ───────────────────
-- AsyncPostgresSaver.from_conn_string() emits unqualified queries
-- (`SELECT ... FROM checkpoints WHERE thread_id = $1 ...`). Migration 001
-- placed those tables in the `langgraph` schema, so without an explicit
-- search_path they fail with `relation "checkpoints" does not exist`. The
-- heartbeat cron and run-control resume handler both depend on this; the
-- bug surfaces as a minute-by-minute crash loop in heartbeat_cron and a
-- silent no-op on Force Resume. Setting the role-level default search_path
-- is the cleanest fix because asyncpg's DSN parser does not accept the
-- libpq `?options=-c search_path=...` syntax.
ALTER ROLE postgres SET search_path TO langgraph, public;
