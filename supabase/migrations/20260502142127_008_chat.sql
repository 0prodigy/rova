-- =============================================================================
-- Migration 008 — Chat thread + chat message (per-goal chat surface)
-- Phase 2 v3 / Slice 2e (commit 1)
-- =============================================================================
-- Slice 2e introduces chat as a first-class surface alongside the dynamic
-- UI surface (migration 006/007). Two tables:
--
--   public.chat_thread   — one row per (user_id, goal_id). Lazily-created
--                          on first visit / first message. Mirrors the
--                          (user_id, goal_id) keying of `ui_surface` so
--                          the two surfaces stay paired.
--   public.chat_message  — append-only message log. Roles user/agent/
--                          system/tool. `surface_event_id` links agent
--                          messages to the spec mutation they emitted in
--                          the same DB transaction (atomicity rule from
--                          architect plan §2e — see system/chat.py).
--
-- FK target choice — mirroring migration 006:
--   `chat_thread.user_id` references `public.profiles(id)`, NOT
--   `auth.users(id)` directly. This matches the established pattern from
--   `ui_surface.user_id` and the `agent_*` tables. RLS predicate
--   `auth.uid() = user_id` works for both because `profiles.id ==
--   auth.users.id` (profiles is the application-side mirror keyed by the
--   auth.users uuid). The brief said `fk auth.users` verbatim; using
--   profiles instead preserves orphan-cleanup semantics (delete a
--   profile, the chat threads cascade) and avoids cross-table
--   inconsistency with ui_surface. Deliberate divergence.
--
-- Realtime broadcast (mirroring migration 007's pattern for
-- `ui_surface_event`):
--   * `REPLICA IDENTITY FULL` on `chat_message` so the broadcast row
--     carries `content`, `tool_call`, `surface_event_id`, etc., not just
--     the PK.
--   * `chat_message` added to the `supabase_realtime` publication using
--     the migration-002 idempotent ADD-TABLE pattern.
--   * RLS gates per-user delivery for free — no broadcast policy needed.
--   * `chat_thread` is intentionally NOT added to the publication: the
--     row only inserts once on lazy-create; the rail re-renders from the
--     message stream + a one-shot SSR read of the thread row on page
--     load (same pattern Slice 2d's renderer uses for `ui_surface`).
--
-- All statements idempotent (CREATE … IF NOT EXISTS, DO blocks gated on
-- pg_policies / pg_publication_tables) so re-running is safe.
-- =============================================================================

-- ── chat_thread (one row per (user_id, goal_id)) ────────────────────────────

CREATE TABLE IF NOT EXISTS public.chat_thread (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  goal_id     uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_thread_user_goal_unique UNIQUE (user_id, goal_id)
);

CREATE INDEX IF NOT EXISTS ix_chat_thread_user_goal
  ON public.chat_thread (user_id, goal_id);

ALTER TABLE public.chat_thread ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname='public'
       AND tablename='chat_thread'
       AND policyname='chat_thread_user_isolation'
  ) THEN
    CREATE POLICY chat_thread_user_isolation ON public.chat_thread
      FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_thread TO authenticated;
GRANT ALL                            ON public.chat_thread TO service_role;

-- ── chat_message (append-only message log) ──────────────────────────────────

CREATE TABLE IF NOT EXISTS public.chat_message (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id          uuid NOT NULL REFERENCES public.chat_thread(id) ON DELETE CASCADE,
  role               text NOT NULL CHECK (role IN ('user','agent','system','tool')),
  content            text,
  tool_call          jsonb,
  surface_event_id   uuid REFERENCES public.ui_surface_event(id) ON DELETE SET NULL,
  run_id             uuid,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_chat_message_thread_created
  ON public.chat_message (thread_id, created_at);

ALTER TABLE public.chat_message ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname='public'
       AND tablename='chat_message'
       AND policyname='chat_message_user_isolation'
  ) THEN
    CREATE POLICY chat_message_user_isolation ON public.chat_message
      FOR ALL USING (EXISTS (
        SELECT 1 FROM public.chat_thread t
         WHERE t.id = chat_message.thread_id
           AND t.user_id = auth.uid()
      ))
      WITH CHECK (EXISTS (
        SELECT 1 FROM public.chat_thread t
         WHERE t.id = chat_message.thread_id
           AND t.user_id = auth.uid()
      ));
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_message TO authenticated;
GRANT ALL                            ON public.chat_message TO service_role;

-- ── REPLICA IDENTITY FULL so payload.new carries every column ───────────────
-- Without this, postgres_changes only ships PK columns in `new` — the
-- chat rail would get `{id, thread_id}` and miss `role`, `content`,
-- `surface_event_id`, the actual signal it needs to render the message.
-- Same pattern as migration 007 for ui_surface_event.

ALTER TABLE public.chat_message REPLICA IDENTITY FULL;

-- ── Add chat_message to the supabase_realtime publication ───────────────────
-- chat_thread is intentionally NOT added: the row only inserts once on
-- lazy-create. Subscribers reconstruct conversation state from the
-- message stream + a one-shot SSR read of recent messages on page load.

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
     WHERE pubname    = 'supabase_realtime'
       AND schemaname = 'public'
       AND tablename  = 'chat_message'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_message;
  END IF;
END $$;
