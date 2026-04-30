-- =============================================================================
-- Migration 038 — tool_registry: broaden category check constraint
-- Depends on: migration 026 (created the original constraint), migration 029
--             (introduced 'web-browse', 'web-search', 'web-fetch' values that
--             violated the original constraint and blocked db reset).
--
-- Fix: drop the original 7-value check, re-add with the granular taxonomy
--      that 029+ inserts assume. Includes forward-compatible categories for
--      the career and creator products (migrations 036/037).
-- =============================================================================

ALTER TABLE public.tool_registry
  DROP CONSTRAINT IF EXISTS tool_registry_category_check;

ALTER TABLE public.tool_registry
  ADD CONSTRAINT tool_registry_category_check
  CHECK (category IN (
    -- Original 7 (migration 026)
    'shell', 'file', 'web', 'memory', 'hitl', 'git', 'custom',
    -- Granular web subcategories (migration 029)
    'web-search', 'web-browse', 'web-fetch',
    -- Career product (migration 036 + Fleet CAREER tools)
    'career-portals', 'career-pdf', 'career-stories', 'career-negotiation',
    -- Creator product (migration 037 + Fleet CREATOR tools)
    'creator-compose', 'creator-voice', 'creator-swipe',
    'creator-collab', 'creator-publish'
  ));

COMMENT ON CONSTRAINT tool_registry_category_check ON public.tool_registry IS
  'Functional category for filtering and safety gating. Granular web-* and '
  'product-specific (career-*, creator-*) categories registered when the '
  'corresponding tool sets ship.';
