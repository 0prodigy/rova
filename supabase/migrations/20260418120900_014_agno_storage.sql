-- =============================================================================
-- Migration 014 — Agno session + memory tables (agno_sessions schema)
-- Depends on: 007_agent_memory.sql (for pgvector extension)
--
-- ADR-005: We migration-lock Agno's DDL rather than letting auto_upgrade_schema=True
-- run in production. Rationale: deterministic migrations, no schema drift, clean
-- RLS policy attachment at create time.
--
-- CI runs PostgresStorage(auto_upgrade_schema=True) against an empty DB and
-- diffs the resulting DDL against this file; any drift fails CI.
--
-- Table split rationale (ref: https://github.com/agno-agi/agno/issues/2548):
--   Agno's auto_upgrade_schema=True for mode="team" previously added
--   `team_session_id` to the shared sessions table, causing schema conflicts when
--   mixing agent and team sessions. We avoid this by maintaining two separate
--   tables: agno_agent_sessions (mode=agent) and agno_team_sessions (mode=team).
--   Both Agno classes are configured with explicit table_name to point to the
--   correct table, and auto_upgrade_schema=False prevents any further DDL changes.
--
-- Source: https://github.com/agno-agi/agno (MPL-2.0)
--   agno.storage.postgres.PostgresStorage
--   agno.db.postgres.PostgresDb
--   cookbook/06_storage/postgres/
-- =============================================================================
-- ROLLBACK:
--   DROP SCHEMA IF EXISTS agno_sessions CASCADE;
-- =============================================================================

-- ── Schema isolation ──────────────────────────────────────────────────────────
-- All Agno tables live in agno_sessions schema, not public.
-- Service-role-only access; never exposed to client connections.
CREATE SCHEMA IF NOT EXISTS agno_sessions;

-- ── Table: agno_agent_sessions ────────────────────────────────────────────────
-- Mirrors agno.storage.postgres.PostgresStorage(mode='agent') DDL.
-- Holds per-agent session: message history, tool trace, memory blob.
-- session_id = Rova run_id; rehydration via Agent(session_id=run_id).
CREATE TABLE IF NOT EXISTS agno_sessions.agno_agent_sessions (
  session_id      text PRIMARY KEY,
  -- Agno agent identifier (class name or agent.agent_id)
  agent_id        text,
  -- If this agent is a team member, the parent team session id
  team_session_id text,
  -- Rova user id (text, not uuid FK — Agno stores as text)
  user_id         text,
  -- Agno's full memory blob: { messages: [], runs: [], tools: [] }
  memory          jsonb,
  -- Arbitrary session-level data (goal context, etc.)
  session_data    jsonb,
  -- Any extra metadata Agno or adapters need
  extra_data      jsonb,
  -- Unix epoch timestamps (Agno convention: bigint, not timestamptz)
  created_at      bigint,
  updated_at      bigint
);

COMMENT ON TABLE agno_sessions.agno_agent_sessions IS
  'Agno agent session state. One row per agent run (session_id = run_id). '
  'DDL mirrors agno.storage.postgres.PostgresStorage(mode="agent"). '
  'See https://github.com/agno-agi/agno/issues/2548 for two-table split rationale.';

CREATE INDEX IF NOT EXISTS idx_agno_agent_sessions_user
  ON agno_sessions.agno_agent_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_agno_agent_sessions_team
  ON agno_sessions.agno_agent_sessions(team_session_id)
  WHERE team_session_id IS NOT NULL;

-- ── Table: agno_team_sessions ─────────────────────────────────────────────────
-- Mirrors agno.storage.postgres.PostgresStorage(mode='team') DDL.
-- Separate table to avoid issue #2548 team_session_id column conflicts.
CREATE TABLE IF NOT EXISTS agno_sessions.agno_team_sessions (
  session_id    text PRIMARY KEY,
  -- Agno Team identifier
  team_id       text,
  user_id       text,
  -- Shared team memory (leader + member interactions)
  memory        jsonb,
  session_data  jsonb,
  extra_data    jsonb,
  created_at    bigint,
  updated_at    bigint
);

COMMENT ON TABLE agno_sessions.agno_team_sessions IS
  'Agno team session state. One row per team run. Kept separate from '
  'agno_agent_sessions to avoid issue #2548 schema conflict.';

CREATE INDEX IF NOT EXISTS idx_agno_team_sessions_user
  ON agno_sessions.agno_team_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_agno_team_sessions_team
  ON agno_sessions.agno_team_sessions(team_id);

-- ── Table: agno_memories ──────────────────────────────────────────────────────
-- Agno memory v2: long-term user memory extracted by Agno's Memory module.
-- Complements our public.agent_memory_long (which has pgvector embeddings).
-- Agno writes here via its own Memory interface; we write agent_memory_long
-- for semantic retrieval. Both are queried via AgnoMemoryAdapter.
CREATE TABLE IF NOT EXISTS agno_sessions.agno_memories (
  memory_id   text PRIMARY KEY,
  memory      text NOT NULL,
  -- Extracted topic tags (jsonb array)
  topics      jsonb,
  -- Original input that produced this memory
  input       text,
  user_id     text,
  agent_id    text,
  team_id     text,
  -- Unix epoch timestamp
  updated_at  bigint
);

COMMENT ON TABLE agno_sessions.agno_memories IS
  'Agno memory v2 long-term user memory. One row per extracted memory fact. '
  'Agno reads/writes via its Memory interface; our tools/memory.py reads '
  'public.agent_memory_long for vector similarity retrieval.';

CREATE INDEX IF NOT EXISTS idx_agno_memories_user
  ON agno_sessions.agno_memories(user_id);
CREATE INDEX IF NOT EXISTS idx_agno_memories_agent
  ON agno_sessions.agno_memories(agent_id);

-- ── No RLS on agno_sessions.* ─────────────────────────────────────────────────
-- These tables are accessed exclusively via the service role (Agno Python process).
-- Cross-user isolation is enforced at the adapter boundary:
--   - Agno always receives an explicit session_id = run_id (never user-supplied).
--   - Our service never forwards arbitrary session_id from client HTTP input.
--   - All Agno calls include user_id in session context; adapters assert it matches.
-- RLS is NOT enabled on this schema. If Supabase ever exposes agno_sessions to
-- anon/authenticated roles, this must be revisited.

-- ── GDPR deletion handler (NOTE for application layer) ───────────────────────
-- On auth.users DELETE, our domain tables cascade via FK.
-- agno_sessions tables store user_id as TEXT with no FK, so no cascade.
-- The user-deletion handler in rova-agent/src/handlers/delete_user.py must
-- explicitly DELETE FROM agno_sessions.agno_agent_sessions WHERE user_id = $1
-- (and same for agno_team_sessions, agno_memories).
