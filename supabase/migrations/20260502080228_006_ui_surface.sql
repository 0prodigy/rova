-- =============================================================================
-- Migration 006 — UI Surface (engine primitive storage + broadcast trigger)
-- Phase 2 v3 / Slice 2c
-- =============================================================================
-- Slice 2c introduces the dynamic-UI engine primitive. The agent emits spec
-- snapshots and patches; the frontend (Slice 2d) renders them and subscribes
-- to a Realtime channel for live updates. Two tables hit `public`:
--
--   public.ui_surface         — one row per (user_id, goal_id), holds the
--                               current spec + version. UPSERT-y semantics
--                               via UPDATE in `system.ui.UISurface`.
--   public.ui_surface_event   — append-only log of every replace/patch/
--                               set_data the agent emits. Drives the
--                               Realtime broadcast on INSERT.
--
-- RLS:
--   * `ui_surface` — `auth.uid() = user_id` direct check.
--   * `ui_surface_event` — subquery walks `surface_id → ui_surface.user_id`,
--     same pattern Slice 2b used for `ext_seo_auditor.pages` etc.
--
-- Realtime broadcast:
--   * Trigger on `ui_surface_event` INSERT calls `pg_notify('rova_ui_surface',
--     ...payload...)`. v1 ships pg_notify because the renderer (Slice 2d) is
--     not yet wired and we cannot introspect whether `realtime.broadcast_changes`
--     is enabled on this Supabase project from a migration. Slice 2d will
--     swap to `realtime.send('surface:'||surface_id::text, ...)` once it has
--     a live channel subscriber to verify against. The pg_notify payload
--     shape matches what realtime.send would carry, so the renderer code
--     path is the only thing that changes in 2d.
--
-- All statements are idempotent (CREATE … IF NOT EXISTS, DO blocks gated on
-- pg_policies / pg_trigger / pg_proc) so re-running is safe.
-- =============================================================================

-- ── ui_surface (one row per (user_id, goal_id)) ─────────────────────────────

CREATE TABLE IF NOT EXISTS public.ui_surface (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  goal_id            uuid NOT NULL,
  product            text NOT NULL,
  current_spec       jsonb NOT NULL,
  current_version    int  NOT NULL DEFAULT 1,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ui_surface_user_goal_unique UNIQUE (user_id, goal_id)
);

CREATE INDEX IF NOT EXISTS ix_ui_surface_user_goal
  ON public.ui_surface (user_id, goal_id);

ALTER TABLE public.ui_surface ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='ui_surface' AND policyname='ui_surface_user_isolation') THEN
    CREATE POLICY ui_surface_user_isolation ON public.ui_surface
      FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ui_surface TO authenticated;
GRANT ALL                            ON public.ui_surface TO service_role;

-- updated_at touch (pattern from migration 005)
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_ui_surface_touch_updated_at') THEN
    CREATE TRIGGER trg_ui_surface_touch_updated_at BEFORE UPDATE ON public.ui_surface
      FOR EACH ROW EXECUTE FUNCTION public.fn_touch_updated_at();
  END IF;
EXCEPTION
  WHEN undefined_function THEN
    NULL;
END $$;

-- ── ui_surface_event (append-only patch log) ────────────────────────────────

CREATE TABLE IF NOT EXISTS public.ui_surface_event (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  surface_id   uuid NOT NULL REFERENCES public.ui_surface(id) ON DELETE CASCADE,
  run_id       uuid,
  version      int  NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('replace','patch','set_data')),
  payload      jsonb NOT NULL,
  emitted_by   text NOT NULL CHECK (emitted_by IN ('agent','user','cron')),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_ui_surface_event_surface_version
  ON public.ui_surface_event (surface_id, version);

ALTER TABLE public.ui_surface_event ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='ui_surface_event' AND policyname='ui_surface_event_user_isolation') THEN
    CREATE POLICY ui_surface_event_user_isolation ON public.ui_surface_event
      FOR ALL USING (EXISTS (
        SELECT 1 FROM public.ui_surface s
         WHERE s.id = ui_surface_event.surface_id
           AND s.user_id = auth.uid()
      ))
      WITH CHECK (EXISTS (
        SELECT 1 FROM public.ui_surface s
         WHERE s.id = ui_surface_event.surface_id
           AND s.user_id = auth.uid()
      ));
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ui_surface_event TO authenticated;
GRANT ALL                            ON public.ui_surface_event TO service_role;

-- ── Broadcast trigger on ui_surface_event INSERT ────────────────────────────
-- TODO(2d): swap pg_notify for realtime.send('surface:'||surface_id::text, ...)
-- once the renderer subscriber lands and we can verify the broadcast helper
-- is exposed on this project's Realtime config. The payload shape below
-- mirrors what realtime.send would carry so the swap is a one-line edit.

CREATE OR REPLACE FUNCTION public.fn_ui_surface_event_broadcast()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM pg_notify(
    'rova_ui_surface',
    jsonb_build_object(
      'surface_id', NEW.surface_id,
      'kind',       NEW.kind,
      'version',    NEW.version,
      'payload',    NEW.payload
    )::text
  );
  RETURN NEW;
END;
$$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_ui_surface_event_broadcast') THEN
    CREATE TRIGGER trg_ui_surface_event_broadcast
      AFTER INSERT ON public.ui_surface_event
      FOR EACH ROW EXECUTE FUNCTION public.fn_ui_surface_event_broadcast();
  END IF;
END $$;
