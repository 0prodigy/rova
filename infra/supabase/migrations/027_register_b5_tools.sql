-- =============================================================================
-- Migration 027 — Register B5 HITL tools in tool_registry
-- Wave: P1-B5 (HITL + outcome + skill-request tools)
-- Depends on: 026_generic_engine_v2.sql (tool_registry table + ask_user seed row)
-- =============================================================================
-- Tools registered:
--   ask_user        — enable the 026-seeded (disabled) row, update impl path
--   record_outcome  — new row (B5 registry-native version)
--   request_skill   — new row (B5 self-PR loop)
-- =============================================================================
-- ROLLBACK:
--   UPDATE public.tool_registry SET disabled_at = now() WHERE name IN ('ask_user','record_outcome','request_skill');
-- =============================================================================

-- ── 1. Enable ask_user (seeded disabled in 026; B5 now provides the impl) ────

INSERT INTO public.tool_registry
  (name, version, category, description,
   input_schema, output_schema, implementation_path,
   sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
  (
    'ask_user',
    '1.0.0',
    'hitl',
    'Present a question to the user and pause the run (HITL gate). '
    'Inserts an agent_questions row and emits rova/run.question_pending. '
    'Returns {question_id, status: pending}. Runtime calls interrupt().',
    '{"type":"object","properties":{"question":{"type":"string","description":"Question text ≤500 chars"},"run_id":{"type":"string"},"user_id":{"type":"string"},"options":{"type":"array","items":{"type":"string"},"maxItems":4},"urgency":{"type":"string","enum":["low","normal","high"],"default":"normal"}},"required":["question","run_id","user_id"]}',
    '{"type":"object","properties":{"question_id":{"type":"string"},"status":{"type":"string","enum":["pending"]}}}',
    'rova_agent.tools.hitl.ask_user:AskUserTool',
    false,
    false,
    NULL,
    NULL   -- enabled
  )
ON CONFLICT (name) DO UPDATE SET
  version              = EXCLUDED.version,
  category             = EXCLUDED.category,
  description          = EXCLUDED.description,
  input_schema         = EXCLUDED.input_schema,
  output_schema        = EXCLUDED.output_schema,
  implementation_path  = EXCLUDED.implementation_path,
  sandbox_required     = EXCLUDED.sandbox_required,
  auth_required        = EXCLUDED.auth_required,
  auth_keys            = EXCLUDED.auth_keys,
  disabled_at          = NULL,   -- enable if previously disabled
  updated_at           = now();


-- ── 2. Register record_outcome ────────────────────────────────────────────────

INSERT INTO public.tool_registry
  (name, version, category, description,
   input_schema, output_schema, implementation_path,
   sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
  (
    'record_outcome',
    '1.0.0',
    'hitl',
    'Write an agent_observations row (thought/action/outcome triple). '
    'Emits rova/run.outcome_recorded. Call after every external state change.',
    '{"type":"object","properties":{"run_id":{"type":"string"},"node":{"type":"string"},"thought":{"type":"string","description":"≤200 chars","maxLength":200},"action":{"type":"string"},"outcome":{"type":"string"},"success":{"type":"boolean"},"metadata":{"type":"object"}},"required":["run_id","node","thought","action","outcome","success"]}',
    '{"type":"object","properties":{"observation_id":{"type":"string"}}}',
    'rova_agent.tools.hitl.record_outcome:RecordOutcomeTool',
    false,
    false,
    NULL,
    NULL   -- enabled
  )
ON CONFLICT (name) DO UPDATE SET
  version              = EXCLUDED.version,
  category             = EXCLUDED.category,
  description          = EXCLUDED.description,
  input_schema         = EXCLUDED.input_schema,
  output_schema        = EXCLUDED.output_schema,
  implementation_path  = EXCLUDED.implementation_path,
  sandbox_required     = EXCLUDED.sandbox_required,
  auth_required        = EXCLUDED.auth_required,
  auth_keys            = EXCLUDED.auth_keys,
  disabled_at          = NULL,
  updated_at           = now();


-- ── 3. Register request_skill ────────────────────────────────────────────────

INSERT INTO public.tool_registry
  (name, version, category, description,
   input_schema, output_schema, implementation_path,
   sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
  (
    'request_skill',
    '1.0.0',
    'hitl',
    'Signal a capability gap: insert a skill_requests row and emit '
    'rova/skill.request (LOCKED schema, D-wave consumers depend on this). '
    'Returns {skill_request_id, status: pending}.',
    '{"type":"object","properties":{"run_id":{"type":"string"},"user_id":{"type":"string"},"description":{"type":"string"},"proposed_signature":{"type":"object","description":"Must contain name, args, returns fields"}},"required":["run_id","user_id","description","proposed_signature"]}',
    '{"type":"object","properties":{"skill_request_id":{"type":"string"},"status":{"type":"string","enum":["pending"]}}}',
    'rova_agent.tools.hitl.request_skill:RequestSkillTool',
    false,
    false,
    NULL,
    NULL   -- enabled
  )
ON CONFLICT (name) DO UPDATE SET
  version              = EXCLUDED.version,
  category             = EXCLUDED.category,
  description          = EXCLUDED.description,
  input_schema         = EXCLUDED.input_schema,
  output_schema        = EXCLUDED.output_schema,
  implementation_path  = EXCLUDED.implementation_path,
  sandbox_required     = EXCLUDED.sandbox_required,
  auth_required        = EXCLUDED.auth_required,
  auth_keys            = EXCLUDED.auth_keys,
  disabled_at          = NULL,
  updated_at           = now();
