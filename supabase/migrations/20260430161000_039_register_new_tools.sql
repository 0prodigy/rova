-- =============================================================================
-- Migration 039 — register Fleet CAREER + Fleet CREATOR tools in tool_registry
-- Depends on: 026 (tool_registry table), 038 (broadened category check).
--
-- Each tool's input/output schemas are intentionally `'{}'::jsonb` — the tool
-- modules under rova_agent.tools.registry self-document via their pydantic
-- BaseTool args_schema; this registry row only gates dispatch (name → import
-- path) and surfaces category/sandbox/auth metadata.
--
-- Idempotent on tool_registry.name (UNIQUE, see migration 026).
-- =============================================================================

INSERT INTO public.tool_registry
  (name, version, category, description,
   input_schema, output_schema, implementation_path,
   sandbox_required, auth_required, auth_keys)
VALUES
  -- ── Fleet CAREER ────────────────────────────────────────────────────────────
  (
    'portals_scan',
    '1.0.0',
    'career-portals',
    'Scan enabled company portals (Greenhouse/Lever/Workday/etc.) for fresh '
    'job postings matching the user''s target roles. Dedupes against jobs table.',
    '{}'::jsonb,
    '{}'::jsonb,
    'rova_agent.tools.registry.portals_scan',
    true,
    false,
    NULL
  ),
  (
    'pdf_render',
    '1.0.0',
    'career-pdf',
    'Render a tailored resume or cover letter to PDF for a given job.',
    '{}'::jsonb,
    '{}'::jsonb,
    'rova_agent.tools.registry.pdf_render',
    true,
    false,
    NULL
  ),
  (
    'star_story',
    '1.0.0',
    'career-stories',
    'Draft or retrieve a STAR-format behavioural-interview story matched to a '
    'company / job description; persists to pattern_bank.',
    '{}'::jsonb,
    '{}'::jsonb,
    'rova_agent.tools.registry.star_story',
    true,
    false,
    NULL
  ),
  (
    'negotiation_script',
    '1.0.0',
    'career-negotiation',
    'Generate a salary / equity negotiation script grounded in the user''s '
    'target comp and the role''s posted/inferred band.',
    '{}'::jsonb,
    '{}'::jsonb,
    'rova_agent.tools.registry.negotiation_script',
    true,
    false,
    NULL
  ),
  -- ── Fleet CREATOR ───────────────────────────────────────────────────────────
  (
    'post_compose',
    '1.0.0',
    'creator-compose',
    'Compose per-platform post drafts (LinkedIn / X / IG / TT) from an idea '
    'plus the user''s brand_voice profile.',
    '{}'::jsonb,
    '{}'::jsonb,
    'rova_agent.tools.registry.post_compose',
    true,
    false,
    NULL
  ),
  (
    'brand_voice_match',
    '1.0.0',
    'creator-voice',
    'Score how well a draft matches the user''s brand_voice profile across '
    'tone, vocabulary, and sentence rhythm; returns voice_match dimension.',
    '{}'::jsonb,
    '{}'::jsonb,
    'rova_agent.tools.registry.brand_voice_match',
    true,
    false,
    NULL
  ),
  (
    'swipe_match',
    '1.0.0',
    'creator-swipe',
    'Search the user''s swipe-file in pattern_bank for posts similar to a '
    'target idea; returns top-K with similarity scores.',
    '{}'::jsonb,
    '{}'::jsonb,
    'rova_agent.tools.registry.swipe_match',
    true,
    false,
    NULL
  ),
  (
    'collab_pitch',
    '1.0.0',
    'creator-collab',
    'Draft an outbound brand-collab pitch for a target brand using the user''s '
    'audience stats and prior collab patterns.',
    '{}'::jsonb,
    '{}'::jsonb,
    'rova_agent.tools.registry.collab_pitch',
    true,
    false,
    NULL
  ),
  (
    'post_publish',
    '1.0.0',
    'creator-publish',
    'Publish or schedule a post to the requested platform. Auth flow lands in '
    'P5; ships without auth_required for now.',
    '{}'::jsonb,
    '{}'::jsonb,
    'rova_agent.tools.registry.post_publish',
    true,
    false,
    NULL
  )
ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- End migration 039
-- =============================================================================
