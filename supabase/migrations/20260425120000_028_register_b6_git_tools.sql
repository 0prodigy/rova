-- =============================================================================
-- Migration 027 — tool_registry: register / update B6 git + GitHub PR tools
-- Depends on: tool_registry table (created in A3 wave), migration 026.
-- Owner: B6 (T-P1v3-B6)
--
-- Context:
--   Migration 026 pre-seeded three B6 rows pointing at the old flat-registry
--   path convention (rova_agent.tools.registry.*). B6 ships the tools under
--   the category-subpackage convention used by B2/B3/B4:
--       rova_agent.tools.git.<module>:<ClassName>
--
--   This migration:
--     1. UPDATEs the three pre-seeded rows (git_branch, git_commit, gh_pr_create)
--        with correct paths and auth settings.
--     2. INSERTs the two new rows: git_push, gh_pr_status.
--     3. Enables all 5 rows (disabled_at = NULL = live).
--
--   sandbox_required = TRUE for all 5 (git ops run inside DockerSandbox, ADR-022).
--   auth_required    = TRUE + auth_keys = ['GITHUB_TOKEN'] for PR tools only.
--
-- RLS: service-role only (tool_registry is internal infra, not user-facing data).
-- NOTIFY on update so a running registry hot-reloads.
-- =============================================================================

-- ── 1. Update pre-seeded rows from migration 026 ──────────────────────────────

UPDATE public.tool_registry
SET
    implementation_path = 'rova_agent.tools.git.branch:GitBranchTool',
    version             = '1.0.0',
    category            = 'git',
    sandbox_required    = true,
    auth_required       = false,
    auth_keys           = ARRAY[]::text[],
    disabled_at         = NULL,   -- enable: B6 has shipped
    updated_at          = now()
WHERE name = 'git_branch';

UPDATE public.tool_registry
SET
    implementation_path = 'rova_agent.tools.git.commit:GitCommitTool',
    version             = '1.0.0',
    category            = 'git',
    sandbox_required    = true,
    auth_required       = false,
    auth_keys           = ARRAY[]::text[],
    disabled_at         = NULL,
    updated_at          = now()
WHERE name = 'git_commit';

UPDATE public.tool_registry
SET
    implementation_path = 'rova_agent.tools.git.pr_create:GhPrCreateTool',
    version             = '1.0.0',
    category            = 'git',
    sandbox_required    = true,
    auth_required       = true,
    auth_keys           = ARRAY['GITHUB_TOKEN']::text[],
    disabled_at         = NULL,
    updated_at          = now()
WHERE name = 'gh_pr_create';

-- ── 2. Insert new rows: git_push, gh_pr_status ────────────────────────────────

INSERT INTO public.tool_registry
    (name, version, category, description, implementation_path,
     sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
    (
        'git_push',
        '1.0.0',
        'git',
        'Push a local branch to a remote. Refuses main/master. Never --force.',
        'rova_agent.tools.git.push:GitPushTool',
        true,
        false,
        ARRAY[]::text[],
        NULL   -- enabled immediately
    ),
    (
        'gh_pr_status',
        '1.0.0',
        'git',
        'Query the state, mergeability, reviews, and CI checks of a GitHub PR.',
        'rova_agent.tools.git.pr_status:GhPrStatusTool',
        true,
        true,
        ARRAY['GITHUB_TOKEN']::text[],
        NULL
    )
ON CONFLICT (name) DO UPDATE SET
    implementation_path = EXCLUDED.implementation_path,
    version             = EXCLUDED.version,
    category            = EXCLUDED.category,
    sandbox_required    = EXCLUDED.sandbox_required,
    auth_required       = EXCLUDED.auth_required,
    auth_keys           = EXCLUDED.auth_keys,
    disabled_at         = EXCLUDED.disabled_at,
    updated_at          = now();

-- ── 3. Hot-reload notify ─────────────────────────────────────────────────────

SELECT pg_notify('tool_registry_update', 'b6_git_tools_registered');
