-- =============================================================================
-- Migration 026 — generic agent engine v2: tool_registry, skill_library,
--                 cross_user_skills, goal_runs_v2 columns, skill_requests
-- Wave: P1-W1 (Foundation)
-- Depends on: 005_agent_runs.sql, 007_agent_memory.sql (pgvector), 023_agent_runs_obs_extension.sql
-- =============================================================================
-- Tables created:
--   public.tool_registry        — hot-reloadable tool catalogue (service-role writes)
--   public.skill_library        — per-user captured patterns from successful runs
--   public.cross_user_skills    — PII-scrubbed promoted skills, read-all
--   public.skill_requests       — self-PR loop requests for new tools
-- Columns added to agent_runs:
--   product_surface             — "career" | "social" | "generic"
--   plan                        — jsonb DAG of subgoals (goal_runs_v2 field)
--   thread_id                   — LangGraph checkpointer thread key
-- Enum values added to agent_run_status:
--   'planning'                  — run is in intake/planning phase
--   'awaiting_hitl'             — run is waiting for a human-in-the-loop action
-- =============================================================================
-- CONFLICT NOTES (documented in agent-workspace/02-outputs/T-P1-W1-db/questions.md):
--   1. ADR-027 specifies a single `skills` table (scope: user|shared); this
--      migration uses two tables (skill_library + cross_user_skills) per the
--      brief's explicit schema. The ADR-027 shape will be the canonical target
--      in the T-P1-memory wave; these tables are forward-compatible.
--   2. Brief specifies vector(1536) for skill embeddings; existing memory tables
--      use vector(768). Skill retrieval must use a separate embedding pass with
--      a 1536-dim model (e.g. text-embedding-3-small). Planner flagged.
-- =============================================================================
-- ROLLBACK:
--   DROP TABLE IF EXISTS public.skill_requests   CASCADE;
--   DROP TABLE IF EXISTS public.cross_user_skills CASCADE;
--   DROP TABLE IF EXISTS public.skill_library     CASCADE;
--   DROP TABLE IF EXISTS public.tool_registry     CASCADE;
--   ALTER TABLE public.agent_runs DROP COLUMN IF EXISTS product_surface;
--   ALTER TABLE public.agent_runs DROP COLUMN IF EXISTS plan;
--   ALTER TABLE public.agent_runs DROP COLUMN IF EXISTS thread_id;
--   -- Note: enum value removal requires recreating the enum; see Postgres docs.
-- =============================================================================

-- ── 0. Extend agent_run_status enum ──────────────────────────────────────────
-- 'planning': run is in the intake/goal-planning phase before execution begins.
-- 'awaiting_hitl': run is parked waiting for a human-in-the-loop action
--   (distinct from 'waiting_approval' which is for approval_queue items;
--    awaiting_hitl covers broader HITL gates: missing info, access requests, etc.)
DO $$ BEGIN
  ALTER TYPE agent_run_status ADD VALUE IF NOT EXISTS 'planning';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TYPE agent_run_status ADD VALUE IF NOT EXISTS 'awaiting_hitl';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 1. Extend agent_runs with goal_runs_v2 columns ───────────────────────────
-- `product_surface` — broad product area for the run: "career" | "social" | "generic"
ALTER TABLE public.agent_runs
  ADD COLUMN IF NOT EXISTS product_surface text
  CHECK (product_surface IN ('career', 'social', 'generic'));

-- `plan` — DAG of subgoals authored at planning time and updated each tick.
-- Shape: { "nodes": [{id, label, tool, status}], "edges": [{from, to}] }
ALTER TABLE public.agent_runs
  ADD COLUMN IF NOT EXISTS plan jsonb NOT NULL DEFAULT '{}';

-- `thread_id` — LangGraph Postgres checkpointer thread key.
-- Distinct from `agno_session_id` (legacy Agno) and `inngest_run_id`.
-- Format: run_id as text (UUID). Set to id::text on row creation.
ALTER TABLE public.agent_runs
  ADD COLUMN IF NOT EXISTS thread_id text;

CREATE UNIQUE INDEX IF NOT EXISTS uidx_agent_runs_thread_id
  ON public.agent_runs(thread_id)
  WHERE thread_id IS NOT NULL;

-- ── 2. Table: tool_registry ───────────────────────────────────────────────────
-- Hot-reloadable catalogue of tools available to the agent runtime.
-- RLS: read-all-authenticated; write only by service role.
CREATE TABLE IF NOT EXISTS public.tool_registry (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Unique tool name used in agent tool calls and skill_library.required_tools
  name                 text UNIQUE NOT NULL,
  -- Semantic version (e.g. "1.0.0")
  version              text NOT NULL,
  -- Functional category for filtering and safety gating
  category             text NOT NULL
    CHECK (category IN ('shell', 'file', 'web', 'memory', 'hitl', 'git', 'custom')),
  description          text NOT NULL,
  -- JSON Schema for tool call arguments (validated by tool dispatcher)
  input_schema         jsonb NOT NULL DEFAULT '{}',
  -- JSON Schema for tool return value (validated by tool dispatcher)
  output_schema        jsonb NOT NULL DEFAULT '{}',
  -- Python module dotted path — e.g. "rova_agent.tools.web.search"
  -- Loaded dynamically by the tool dispatcher; must be importable.
  implementation_path  text NOT NULL,
  -- Whether this tool runs inside the DockerSandbox (ADR-022)
  sandbox_required     boolean NOT NULL DEFAULT true,
  -- Whether user must supply credentials (e.g. LinkedIn token)
  auth_required        boolean NOT NULL DEFAULT false,
  -- Env-variable NAMES this tool reads at runtime (never values/secrets)
  -- Example: ARRAY['TAVILY_API_KEY', 'OPENAI_API_KEY']
  auth_keys            text[],
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  -- Soft-disabled: non-null means tool is excluded from dispatch
  disabled_at          timestamptz,
  -- If this tool was generated by the self-PR loop, link to originating skill
  created_by_skill_id  uuid  -- FK set below after skill_library exists
);

COMMENT ON TABLE public.tool_registry IS
  'Hot-reloadable catalogue of all tools available to the agent runtime. '
  'Reads at dispatch time; disabled_at IS NOT NULL = excluded. '
  'auth_keys stores env-var NAMES only, never credential values.';

COMMENT ON COLUMN public.tool_registry.auth_keys IS
  'Names of environment variables this tool reads (e.g. TAVILY_API_KEY). '
  'Never store actual credential values here — only env-var name strings.';

CREATE INDEX IF NOT EXISTS idx_tool_registry_category
  ON public.tool_registry(category);

CREATE INDEX IF NOT EXISTS idx_tool_registry_name
  ON public.tool_registry(name);

CREATE INDEX IF NOT EXISTS idx_tool_registry_active
  ON public.tool_registry(name)
  WHERE disabled_at IS NULL;

-- ── RLS: tool_registry ────────────────────────────────────────────────────────
ALTER TABLE public.tool_registry ENABLE ROW LEVEL SECURITY;

-- All authenticated users can read active tools
DO $$ BEGIN
  CREATE POLICY "tool_registry_read_authenticated"
    ON public.tool_registry FOR SELECT
    TO authenticated
    USING (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 3. Table: skill_library ───────────────────────────────────────────────────
-- Per-user captured patterns from successful runs. Stored privately;
-- promotable to cross_user_skills after PII scrub + moderation gate.
-- RLS: read/write own user only.
CREATE TABLE IF NOT EXISTS public.skill_library (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Owner. References profiles (not auth.users) per project FK convention.
  user_id          uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- Goal type taxonomy: "career.job_apply" | "social.linkedin_post" | etc.
  goal_type        text NOT NULL,
  title            text NOT NULL,
  description      text NOT NULL,
  -- 1536-dimensional embedding for similarity search.
  -- NOTE: distinct dimension from agent_memory_long (768-dim).
  -- Must use text-embedding-3-small or equivalent 1536-dim model for retrieval.
  embedding        vector(1536),
  -- The reusable plan template (ordered steps, tool calls)
  plan_template    jsonb NOT NULL DEFAULT '{}',
  -- Tool names from tool_registry.name that this skill requires
  required_tools   text[],
  success_count    int NOT NULL DEFAULT 1,
  failure_count    int NOT NULL DEFAULT 0,
  last_used_at     timestamptz NOT NULL DEFAULT now(),
  created_at       timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.skill_library IS
  'Per-user captured patterns from successful runs. Private until promoted. '
  'embedding is vector(1536) — use text-embedding-3-small for queries (not 768-dim Gemini).';

-- HNSW index for fast approximate nearest-neighbour search on user skill retrieval.
-- Parameters match 007_agent_memory.sql: m=16, ef_construction=64.
CREATE INDEX IF NOT EXISTS idx_skill_library_hnsw
  ON public.skill_library
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS idx_skill_library_user_goal
  ON public.skill_library(user_id, goal_type);

CREATE INDEX IF NOT EXISTS idx_skill_library_user_id
  ON public.skill_library(user_id);

-- ── RLS: skill_library ────────────────────────────────────────────────────────
ALTER TABLE public.skill_library ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "skill_library_user_isolation"
    ON public.skill_library FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 4. Table: cross_user_skills ───────────────────────────────────────────────
-- Promoted skills from skill_library after PII scrub + moderation gate.
-- Shared read-all; write only by service role (promotion pipeline).
-- See ADR-026 §"Shared (cross-user) layer" for promotion gate requirements.
CREATE TABLE IF NOT EXISTS public.cross_user_skills (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Audit trail: which skill_library row this was promoted from
  source_skill_id  uuid REFERENCES public.skill_library(id) ON DELETE SET NULL,
  goal_type        text NOT NULL,
  title            text NOT NULL,
  description      text NOT NULL,
  -- 1536-dimensional embedding (same model as skill_library for cross-table search)
  embedding        vector(1536),
  -- PII-scrubbed plan template
  plan_template    jsonb NOT NULL DEFAULT '{}',
  required_tools   text[],
  promoted_at      timestamptz NOT NULL DEFAULT now(),
  -- How many distinct users have adopted this skill in their runs
  adoption_count   int NOT NULL DEFAULT 0
);

COMMENT ON TABLE public.cross_user_skills IS
  'Promoted skills from skill_library after PII scrub + moderation gate. '
  'Write only by service role (promotion pipeline per ADR-026). '
  'Read by all authenticated users for cross-user skill discovery.';

-- HNSW index for semantic skill discovery across all users.
CREATE INDEX IF NOT EXISTS idx_cross_skills_hnsw
  ON public.cross_user_skills
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS idx_cross_skills_goal_type
  ON public.cross_user_skills(goal_type);

CREATE INDEX IF NOT EXISTS idx_cross_skills_promoted_at
  ON public.cross_user_skills(promoted_at DESC);

-- ── RLS: cross_user_skills ────────────────────────────────────────────────────
ALTER TABLE public.cross_user_skills ENABLE ROW LEVEL SECURITY;

-- All authenticated users can read promoted skills
DO $$ BEGIN
  CREATE POLICY "cross_user_skills_read_authenticated"
    ON public.cross_user_skills FOR SELECT
    TO authenticated
    USING (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 5. Add FK from tool_registry → skill_library ─────────────────────────────
-- Deferred FK: tool_registry.created_by_skill_id → skill_library.id
-- (skill_library must exist first; FK added here after both tables created)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'tool_registry_created_by_skill_id_fkey'
      AND table_name = 'tool_registry'
  ) THEN
    ALTER TABLE public.tool_registry
      ADD CONSTRAINT tool_registry_created_by_skill_id_fkey
      FOREIGN KEY (created_by_skill_id)
      REFERENCES public.skill_library(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- ── 6. Table: skill_requests ──────────────────────────────────────────────────
-- Self-PR loop: agent proposes a new tool, humans or CI build + merge it.
-- Linked to a goal run and user. Service role writes status transitions.
-- RLS: user can read their own requests; service role writes all columns.
CREATE TABLE IF NOT EXISTS public.skill_requests (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The run that determined this skill is missing
  run_id              uuid NOT NULL REFERENCES public.agent_runs(id) ON DELETE CASCADE,
  -- User who owns the run (denormalized for RLS)
  user_id             uuid NOT NULL REFERENCES public.profiles(id)   ON DELETE CASCADE,
  -- Natural-language description of what the agent thinks is missing
  description         text NOT NULL,
  -- Proposed tool signature (name, args schema, return schema)
  -- Shape: { "name": "...", "input_schema": {...}, "output_schema": {...} }
  proposed_signature  jsonb NOT NULL DEFAULT '{}',
  -- Lifecycle state
  status              text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'coding', 'pr_open', 'merged', 'rejected')),
  -- PR URL once the self-PR loop opens a pull request
  pr_url              text,
  created_at          timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.skill_requests IS
  'Self-PR loop: agent proposes a new tool when it finds a capability gap. '
  'Status lifecycle: pending → coding → pr_open → merged | rejected. '
  'Service role transitions status; PR URL set when pr_open.';

CREATE INDEX IF NOT EXISTS idx_skill_requests_run_id
  ON public.skill_requests(run_id);

CREATE INDEX IF NOT EXISTS idx_skill_requests_user_id
  ON public.skill_requests(user_id);

CREATE INDEX IF NOT EXISTS idx_skill_requests_status
  ON public.skill_requests(status)
  WHERE status IN ('pending', 'coding', 'pr_open');

-- ── RLS: skill_requests ───────────────────────────────────────────────────────
ALTER TABLE public.skill_requests ENABLE ROW LEVEL SECURITY;

-- Users can read their own skill requests
DO $$ BEGIN
  CREATE POLICY "skill_requests_user_read"
    ON public.skill_requests FOR SELECT
    USING (auth.uid() = user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── 7. Seed data: tool_registry ───────────────────────────────────────────────
-- Placeholder rows for the four standard tools.
-- disabled_at = now() so the runtime does not attempt to import these paths
-- until the actual implementations are shipped (T-P1-W2+).
-- All implementation_path values are provisional but syntactically valid.
INSERT INTO public.tool_registry
  (name, version, category, description,
   input_schema, output_schema, implementation_path,
   sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
  (
    'web_search',
    '1.0.0',
    'web',
    'Search the web via Tavily API and return structured results. '
    'Accelerator: requires TAVILY_API_KEY.',
    '{"type":"object","properties":{"query":{"type":"string","description":"Search query"},"max_results":{"type":"integer","default":5}},"required":["query"]}',
    '{"type":"object","properties":{"results":{"type":"array","items":{"type":"object","properties":{"title":{"type":"string"},"url":{"type":"string"},"content":{"type":"string"}}}}}}',
    'rova_agent.tools.web.search',
    false,
    true,
    ARRAY['TAVILY_API_KEY'],
    now()
  ),
  (
    'bash_exec',
    '1.0.0',
    'shell',
    'Execute a bash command inside the DockerSandbox. '
    'Always sandbox_required=true. Use for file ops, script runs, and CLI tools.',
    '{"type":"object","properties":{"command":{"type":"string","description":"Bash command to execute"},"timeout_seconds":{"type":"integer","default":30,"maximum":300}},"required":["command"]}',
    '{"type":"object","properties":{"stdout":{"type":"string"},"stderr":{"type":"string"},"exit_code":{"type":"integer"}}}',
    'rova_agent.tools.shell.bash_exec',
    true,
    false,
    NULL,
    now()
  ),
  (
    'file_read',
    '1.0.0',
    'file',
    'Read a file from the sandbox filesystem. Returns content as text. '
    'Operates inside DockerSandbox; path is relative to /workspace.',
    '{"type":"object","properties":{"path":{"type":"string","description":"File path relative to /workspace"},"max_bytes":{"type":"integer","default":65536}},"required":["path"]}',
    '{"type":"object","properties":{"content":{"type":"string"},"size_bytes":{"type":"integer"},"truncated":{"type":"boolean"}}}',
    'rova_agent.tools.file.read',
    true,
    false,
    NULL,
    now()
  ),
  (
    'ask_user',
    '1.0.0',
    'hitl',
    'Pause the run and present a question to the user via the approval queue. '
    'Implements ADR-031 HITL gate. Run resumes when user responds. '
    'No sandbox required; no auth required.',
    '{"type":"object","properties":{"question":{"type":"string","description":"Question to present to user"},"options":{"type":"array","items":{"type":"string"},"description":"Optional list of choices"},"required_fields":{"type":"array","items":{"type":"string"}}},"required":["question"]}',
    '{"type":"object","properties":{"user_response":{"type":"string"},"selected_option":{"type":"string"},"fields":{"type":"object"}}}',
    'rova_agent.tools.hitl.ask_user',
    false,
    false,
    NULL,
    now()
  )
ON CONFLICT (name) DO NOTHING;

-- ── 8. Grant service role on new tables ───────────────────────────────────────
-- Supabase service role can access all public schema tables by default;
-- explicit grants here for clarity (belt-and-suspenders, matching 025's pattern).
GRANT ALL ON public.tool_registry    TO service_role;
GRANT ALL ON public.skill_library    TO service_role;
GRANT ALL ON public.cross_user_skills TO service_role;
GRANT ALL ON public.skill_requests   TO service_role;
