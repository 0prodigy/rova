-- =============================================================================
-- Migration 007 — UI Surface Realtime via Postgres Changes
-- Phase 2 v3 / Slice 2d (commit 4)
-- =============================================================================
-- Slice 2c shipped migration 006 with a `pg_notify`-based broadcast trigger
-- and a TODO(2d) comment to swap to `realtime.send` once a renderer
-- subscriber existed. The Slice 2d implementer surveyed both options:
--
--   1. `realtime.send` (Broadcast mode). Requires a separate broadcast
--      authorization policy on `realtime.messages`; the function
--      signature on different Supabase versions has shifted between
--      `(topic, payload, event)` and `(payload, event, topic, private)`,
--      so writing a portable migration is awkward; and the cloud
--      project's outbound port is sandbox-blocked from this worktree
--      so the function's existence cannot be probed from here.
--
--   2. **Postgres Changes** mode. The `supabase_realtime` publication
--      already exists (migration 002) and the Realtime server enforces
--      RLS on row-level events automatically — `ui_surface_event`'s
--      existing user-isolation policy gates broadcast access for free,
--      no broadcast policy needed. This is the "fall back to Postgres
--      Changes" path the Slice 2d brief explicitly authorises:
--      "If broadcast policy is fiddly, prefer Postgres Changes — RLS
--      does the auth work for free."
--
-- Choice: **Postgres Changes**. Lower risk + zero new auth surface +
-- unblocks 2d without round-tripping with the orchestrator on
-- `realtime.send` semantics. Latency tradeoff (~50-150 ms vs broadcast)
-- is well within the architect plan's 100 ms debounce budget.
--
-- This migration:
--   1. Drops the `pg_notify` trigger + function from migration 006.
--      The TODO(2d) comment in 006 explicitly anticipated a swap; the
--      payload shape we replaced it with (the row itself) is what
--      Postgres Changes already broadcasts.
--   2. Sets REPLICA IDENTITY FULL on `ui_surface_event` so the
--      broadcast row carries the `payload` jsonb column, not just the
--      PK. Same pattern migration 002 used for `agent_runs` /
--      `agent_observations`.
--   3. Idempotently adds `ui_surface_event` to the `supabase_realtime`
--      publication using the migration-002 ADD-TABLE-IF-NOT-EXISTS
--      pattern.
--
-- Net effect: the renderer's
--   client.channel('surface:'||id)
--         .on('postgres_changes',
--             {event:'INSERT', schema:'public',
--              table:'ui_surface_event',
--              filter:'surface_id=eq.'+id},
--             handler)
--         .subscribe()
-- now delivers per-event rows with `kind`, `version`, and `payload`.
-- All idempotent; safe to re-run.
-- =============================================================================

-- ── Drop the migration-006 pg_notify trigger + function ─────────────────────

DROP TRIGGER  IF EXISTS trg_ui_surface_event_broadcast
  ON public.ui_surface_event;

DROP FUNCTION IF EXISTS public.fn_ui_surface_event_broadcast();

-- ── REPLICA IDENTITY FULL so payload.new carries every column ───────────────
-- Without this, postgres_changes only ships PK columns in `new` — the
-- renderer would get `{id, surface_id}` and miss `kind`, `version`,
-- `payload`, the actual signal it needs to apply the event.

ALTER TABLE public.ui_surface_event REPLICA IDENTITY FULL;

-- ── Add ui_surface_event to the supabase_realtime publication ───────────────
-- ui_surface itself is intentionally NOT added: the row mutates on every
-- event already, and emitting both would double-broadcast every change.
-- Subscribers reconstruct state from the event stream + a one-shot SSR
-- read of ui_surface.current_spec on page load.

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname    = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename  = 'ui_surface_event'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ui_surface_event;
  END IF;
END $$;
