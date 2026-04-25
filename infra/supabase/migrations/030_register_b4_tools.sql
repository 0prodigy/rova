-- =============================================================================
-- Migration 030 — Register B4 memory + skill tools in tool_registry
-- Wave: P1-B4 (Memory tools)
-- Depends on: 026_generic_engine_v2.sql (tool_registry table)
-- =============================================================================
-- Upserts 4 tool rows for the B4 memory tools:
--   memory_search    — semantic search over agent_memory_long
--   memory_write     — insert memory with embedding
--   skill_recall     — UNION search skill_library + cross_user_skills
--   skill_promote    — copy skill to cross_user_skills (service-role)
--
-- auth_keys: memory + skill tools require OPENAI_API_KEY for embeddings.
-- sandbox_required: false for all (read/write Supabase DB, no sandbox needed).
-- disabled_at: NULL (tools are active and importable on merge).
-- =============================================================================

INSERT INTO public.tool_registry
  (name, version, category, description,
   input_schema, output_schema, implementation_path,
   sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
  -- ── memory_search ──────────────────────────────────────────────────────────
  (
    'memory_search',
    '1.0.0',
    'memory',
    'Semantic search over user long-term memory (agent_memory_long). '
    'Embeds query via text-embedding-3-small (1536-dim), returns top-k memories '
    'by cosine similarity. RLS-scoped to user_id.',
    '{
      "type": "object",
      "properties": {
        "query":          {"type": "string",  "description": "Natural-language search query"},
        "user_id":        {"type": "string",  "description": "Rova user UUID"},
        "limit":          {"type": "integer", "default": 5, "minimum": 1, "maximum": 20},
        "min_similarity": {"type": "number",  "default": 0.7, "minimum": 0.0, "maximum": 1.0}
      },
      "required": ["query", "user_id"]
    }',
    '{
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "content":    {"type": "string"},
          "metadata":   {"type": "object"},
          "kind":       {"type": "string"},
          "similarity": {"type": "number"}
        }
      }
    }',
    'rova_agent.tools.memory.search',
    false,
    true,
    ARRAY['OPENAI_API_KEY'],
    NULL
  ),
  -- ── memory_write ───────────────────────────────────────────────────────────
  (
    'memory_write',
    '1.0.0',
    'memory',
    'Insert a new memory into agent_memory_long with a 1536-dim embedding. '
    'Usage cost logged to usage_events (category=embedding). '
    'RLS-scoped to user_id.',
    '{
      "type": "object",
      "properties": {
        "content":  {"type": "string",  "description": "Memory content to store"},
        "user_id":  {"type": "string",  "description": "Rova user UUID"},
        "metadata": {"type": "object",  "default": {}},
        "kind":     {
          "type": "string",
          "enum": ["brand_voice", "correction", "lesson", "observation", "outcome", "preference", "fact"],
          "default": "observation"
        }
      },
      "required": ["content", "user_id"]
    }',
    '{
      "type": "object",
      "properties": {
        "id": {"type": "string", "description": "UUID of the created memory row"}
      }
    }',
    'rova_agent.tools.memory.write',
    false,
    true,
    ARRAY['OPENAI_API_KEY'],
    NULL
  ),
  -- ── skill_recall ───────────────────────────────────────────────────────────
  (
    'skill_recall',
    '1.0.0',
    'memory',
    'Find relevant reusable skill patterns (plan templates) by semantic similarity. '
    'Searches user private skill_library AND global cross_user_skills (UNION). '
    'Use at goal-planning time to reuse proven patterns.',
    '{
      "type": "object",
      "properties": {
        "goal_text":  {"type": "string",  "description": "Goal or intent description"},
        "user_id":    {"type": "string",  "description": "Rova user UUID"},
        "goal_type":  {"type": "string",  "description": "Optional goal type filter (e.g. career.job_apply)"},
        "limit":      {"type": "integer", "default": 3, "minimum": 1, "maximum": 10}
      },
      "required": ["goal_text", "user_id"]
    }',
    '{
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "skill_id":      {"type": "string"},
          "source":        {"type": "string", "enum": ["user", "global"]},
          "title":         {"type": "string"},
          "plan_template": {"type": "object"},
          "required_tools":{"type": "array", "items": {"type": "string"}},
          "similarity":    {"type": "number"},
          "success_count": {"type": "integer"}
        }
      }
    }',
    'rova_agent.tools.memory.skill_recall',
    false,
    true,
    ARRAY['OPENAI_API_KEY'],
    NULL
  ),
  -- ── skill_promote ──────────────────────────────────────────────────────────
  (
    'skill_promote',
    '1.0.0',
    'memory',
    'Promote a user-private skill to the global cross-user skill pool. '
    'Caller must provide PII-scrubbed title, description, and plan template. '
    'Uses service-role DB connection (RLS bypass required for cross_user_skills write). '
    'No auto-PII-detection in v1 — caller is responsible for scrubbing.',
    '{
      "type": "object",
      "properties": {
        "skill_id":                      {"type": "string", "description": "UUID of the skill_library row"},
        "pii_scrubbed_title":            {"type": "string"},
        "pii_scrubbed_description":      {"type": "string"},
        "pii_scrubbed_plan_template":    {"type": "object"}
      },
      "required": ["skill_id", "pii_scrubbed_title", "pii_scrubbed_description", "pii_scrubbed_plan_template"]
    }',
    '{
      "type": "object",
      "properties": {
        "cross_user_skill_id": {"type": "string", "description": "UUID of the new cross_user_skills row"}
      }
    }',
    'rova_agent.tools.memory.skill_promote',
    false,
    true,
    ARRAY['OPENAI_API_KEY'],
    NULL
  )
ON CONFLICT (name) DO UPDATE SET
  version            = EXCLUDED.version,
  description        = EXCLUDED.description,
  input_schema       = EXCLUDED.input_schema,
  output_schema      = EXCLUDED.output_schema,
  implementation_path = EXCLUDED.implementation_path,
  sandbox_required   = EXCLUDED.sandbox_required,
  auth_required      = EXCLUDED.auth_required,
  auth_keys          = EXCLUDED.auth_keys,
  disabled_at        = EXCLUDED.disabled_at,
  updated_at         = now();
