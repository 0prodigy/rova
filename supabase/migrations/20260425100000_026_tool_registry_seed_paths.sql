-- =============================================================================
-- Migration 026 — tool_registry seed: update implementation_path values
-- Depends on: tool_registry table (created in A3 wave).
-- Owner: B1 (T-P1v3-B1)
--
-- Context:
--   The A3 migration seeded four rows with generic paths like
--   "rova_agent.tools.web.search". B2–B6 will create these modules under
--   "rova_agent.tools.registry.<tool>:ClassName". This migration updates the
--   seeds to match the canonical paths that B2–B6 will ship.
--
--   All four rows remain disabled_at IS NOT NULL until B2–B6 implement them.
--
-- NOTIFY on update so a running registry hot-reloads.
-- =============================================================================

-- Update implementation_path values to match B2-B6 output paths + class names.
UPDATE public.tool_registry
SET
    implementation_path = 'rova_agent.tools.registry.bash_exec:BashExecTool',
    updated_at = now()
WHERE name = 'bash_exec';

UPDATE public.tool_registry
SET
    implementation_path = 'rova_agent.tools.registry.file_read:FileReadTool',
    updated_at = now()
WHERE name = 'file_read';

UPDATE public.tool_registry
SET
    implementation_path = 'rova_agent.tools.registry.web_search:WebSearchTool',
    updated_at = now()
WHERE name = 'web_search';

UPDATE public.tool_registry
SET
    implementation_path = 'rova_agent.tools.registry.ask_user:AskUserTool',
    updated_at = now()
WHERE name = 'ask_user';

-- Insert missing seed rows for tools B2-B6 will create (disabled until shipped).
-- file_write and file_edit (B2)
INSERT INTO public.tool_registry
    (name, version, category, description, implementation_path,
     sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
    ('file_write', '1.0.0', 'file',
     'Write content to a path inside the sandbox workspace.',
     'rova_agent.tools.registry.file_write:FileWriteTool',
     true, false, ARRAY[]::text[], now()),
    ('file_edit', '1.0.0', 'file',
     'Replace a specific string in a sandbox file.',
     'rova_agent.tools.registry.file_edit:FileEditTool',
     true, false, ARRAY[]::text[], now())
ON CONFLICT (name) DO UPDATE SET
    implementation_path = EXCLUDED.implementation_path,
    updated_at = now();

-- web_fetch and web_browse (B3)
INSERT INTO public.tool_registry
    (name, version, category, description, implementation_path,
     sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
    ('web_fetch', '1.0.0', 'web',
     'HTTP GET a URL and return text/json/html content.',
     'rova_agent.tools.registry.web_fetch:WebFetchTool',
     false, false, ARRAY[]::text[], now()),
    ('web_browse', '1.0.0', 'web',
     'Open a URL in headless Playwright and optionally interact.',
     'rova_agent.tools.registry.web_browse:WebBrowseTool',
     false, false, ARRAY[]::text[], now())
ON CONFLICT (name) DO UPDATE SET
    implementation_path = EXCLUDED.implementation_path,
    updated_at = now();

-- memory tools (B4)
INSERT INTO public.tool_registry
    (name, version, category, description, implementation_path,
     sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
    ('memory_search', '1.0.0', 'memory',
     'pgvector cosine similarity search over user long-term memory.',
     'rova_agent.tools.registry.memory_search:MemorySearchTool',
     false, false, ARRAY[]::text[], now()),
    ('memory_write', '1.0.0', 'memory',
     'Insert a memory with embedding into user long-term memory.',
     'rova_agent.tools.registry.memory_write:MemoryWriteTool',
     false, false, ARRAY[]::text[], now()),
    ('skill_recall', '1.0.0', 'memory',
     'Look up promoted skills from the skill library by intent.',
     'rova_agent.tools.registry.skill_recall:SkillRecallTool',
     false, false, ARRAY[]::text[], now())
ON CONFLICT (name) DO UPDATE SET
    implementation_path = EXCLUDED.implementation_path,
    updated_at = now();

-- HITL + outcome tools (B5)
INSERT INTO public.tool_registry
    (name, version, category, description, implementation_path,
     sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
    ('record_outcome', '1.0.0', 'hitl',
     'Record a KPI delta and write an agent_observations outcome row.',
     'rova_agent.tools.registry.record_outcome:RecordOutcomeTool',
     false, false, ARRAY[]::text[], now()),
    ('request_skill', '1.0.0', 'hitl',
     'Request a new tool be created by the coder sub-agent (D-wave).',
     'rova_agent.tools.registry.request_skill:RequestSkillTool',
     false, false, ARRAY[]::text[], now())
ON CONFLICT (name) DO UPDATE SET
    implementation_path = EXCLUDED.implementation_path,
    updated_at = now();

-- git tools (B6)
INSERT INTO public.tool_registry
    (name, version, category, description, implementation_path,
     sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
    ('git_branch', '1.0.0', 'git',
     'Create a new git branch in the sandboxed workspace.',
     'rova_agent.tools.registry.git_branch:GitBranchTool',
     true, false, ARRAY[]::text[], now()),
    ('git_commit', '1.0.0', 'git',
     'Stage and commit files in the sandboxed workspace.',
     'rova_agent.tools.registry.git_commit:GitCommitTool',
     true, false, ARRAY[]::text[], now()),
    ('gh_pr_create', '1.0.0', 'git',
     'Open a GitHub pull request from the sandboxed workspace.',
     'rova_agent.tools.registry.gh_pr_create:GhPrCreateTool',
     true, true, ARRAY['GITHUB_TOKEN']::text[], now())
ON CONFLICT (name) DO UPDATE SET
    implementation_path = EXCLUDED.implementation_path,
    updated_at = now();

-- Notify hot-reload listeners
SELECT pg_notify('tool_registry_update', 'seed_paths_updated');
