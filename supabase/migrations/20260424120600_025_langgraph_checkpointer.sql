-- =============================================================================
-- Migration 025 — LangGraph Postgres checkpointer tables
-- T-P0: ADR-020 — LangGraph 1.x durable checkpointer
-- Depends on: nothing (independent schema)
-- =============================================================================
-- Creates dedicated `langgraph` schema with checkpointer tables.
-- Source: langgraph-checkpoint-postgres upstream MIGRATIONS list
--   (langgraph/checkpoint/postgres/base.py — copied verbatim, not invented)
--   Package version at authoring: langgraph-checkpoint-postgres==3.0.5
--
-- Tables:
--   langgraph.checkpoints         — per-thread checkpoint snapshots
--   langgraph.checkpoint_blobs    — channel blob storage (large state values)
--   langgraph.checkpoint_writes   — pending writes buffered per tick
--   langgraph.checkpoint_migrations — migration ledger (managed by the library)
--
-- RLS EXEMPTION (PRINCIPLES.md Hard Rule #7):
--   These tables are owned exclusively by the rova-agent service role.
--   They contain serialised agent state (not user-readable content),
--   are never accessed by Next.js/browser clients, and are not joined
--   against user-facing tables except by the agent service role.
--   RLS is therefore disabled intentionally; service-role credentials
--   (SUPABASE_SERVICE_ROLE_KEY) are the only access path.
--   This is equivalent to the "webhook/idempotency tables" exemption
--   documented in PRINCIPLES.md Hard Rule #7.
-- =============================================================================

-- ── 1. Create langgraph schema ────────────────────────────────────────────────
CREATE SCHEMA IF NOT EXISTS langgraph;

-- ── 2. checkpoints — one row per committed checkpoint ─────────────────────────
-- thread_id = agent_run.id (UUID as text) so one run = one LangGraph thread.
CREATE TABLE IF NOT EXISTS langgraph.checkpoints (
    thread_id            TEXT NOT NULL,
    checkpoint_ns        TEXT NOT NULL DEFAULT '',
    checkpoint_id        TEXT NOT NULL,
    parent_checkpoint_id TEXT,
    type                 TEXT,
    checkpoint           JSONB NOT NULL,
    metadata             JSONB NOT NULL DEFAULT '{}',
    PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id)
);

-- ── 3. checkpoint_blobs — channel blob storage ────────────────────────────────
-- Stores large state channel values that would bloat the checkpoint JSONB.
CREATE TABLE IF NOT EXISTS langgraph.checkpoint_blobs (
    thread_id     TEXT   NOT NULL,
    checkpoint_ns TEXT   NOT NULL DEFAULT '',
    channel       TEXT   NOT NULL,
    version       TEXT   NOT NULL,
    type          TEXT   NOT NULL,
    blob          BYTEA,
    PRIMARY KEY (thread_id, checkpoint_ns, channel, version)
);

-- ── 4. checkpoint_writes — pending writes per task per tick ───────────────────
-- Written atomically with side effects; committed on successful tick completion.
CREATE TABLE IF NOT EXISTS langgraph.checkpoint_writes (
    thread_id     TEXT    NOT NULL,
    checkpoint_ns TEXT    NOT NULL DEFAULT '',
    checkpoint_id TEXT    NOT NULL,
    task_id       TEXT    NOT NULL,
    task_path     TEXT    NOT NULL DEFAULT '',
    idx           INTEGER NOT NULL,
    channel       TEXT    NOT NULL,
    type          TEXT,
    blob          BYTEA   NOT NULL,
    PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
);

-- ── 5. checkpoint_migrations — library migration ledger ───────────────────────
-- The langgraph-checkpoint-postgres library manages this table internally;
-- creating it here so `AsyncPostgresSaver.setup()` is idempotent.
CREATE TABLE IF NOT EXISTS langgraph.checkpoint_migrations (
    v INTEGER PRIMARY KEY
);

-- ── 6. Indexes ────────────────────────────────────────────────────────────────

-- Fast resume: most-recent checkpoint for a given thread
CREATE INDEX IF NOT EXISTS idx_lg_checkpoints_thread
  ON langgraph.checkpoints (thread_id, checkpoint_ns);

-- Fast blob lookup by thread+channel
CREATE INDEX IF NOT EXISTS idx_lg_checkpoint_blobs_thread
  ON langgraph.checkpoint_blobs (thread_id, checkpoint_ns, channel);

-- Fast write lookup by thread+checkpoint
CREATE INDEX IF NOT EXISTS idx_lg_checkpoint_writes_thread
  ON langgraph.checkpoint_writes (thread_id, checkpoint_ns, checkpoint_id);

-- ── 7. RLS: explicitly disabled (service-role exemption — see header comment) ─
-- These tables are in the langgraph schema which is only accessible via
-- service-role credentials. No browser/anon access path exists.
-- No ALTER TABLE … ENABLE ROW LEVEL SECURITY is intentionally absent.

-- ── 8. Grant service role access ─────────────────────────────────────────────
-- Supabase service role can access all schemas by default;
-- this GRANT is an explicit belt-and-suspenders for clarity.
GRANT USAGE ON SCHEMA langgraph TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA langgraph TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA langgraph TO service_role;
