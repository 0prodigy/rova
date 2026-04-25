-- =============================================================================
-- Migration 028 — Register B2 shell + file tools in tool_registry
-- Wave: P1-B2 (shell exec + file management tools)
-- Depends on: 026_generic_engine_v2.sql (tool_registry table)
-- =============================================================================
-- Tools registered:
--   bash_exec       — BashExecTool (asyncio subprocess, sandboxed)
--   file_edit       — FileEditTool (exact-string replace, sandboxed)
--   read_file       — LangChain FileManagementToolkit ReadFileTool
--   write_file      — LangChain FileManagementToolkit WriteFileTool
--   list_directory  — LangChain FileManagementToolkit ListDirectoryTool
--   file_search     — LangChain FileManagementToolkit FileSearchTool
-- =============================================================================
-- ROLLBACK:
--   UPDATE public.tool_registry SET disabled_at = now()
--   WHERE name IN ('bash_exec','file_edit','read_file','write_file','list_directory','file_search');
-- =============================================================================

-- ── 1. bash_exec ─────────────────────────────────────────────────────────────

INSERT INTO public.tool_registry
  (name, version, category, description,
   input_schema, output_schema, implementation_path,
   sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
  (
    'bash_exec',
    '1.0.0',
    'shell',
    'Execute a shell command inside the Rova sandbox (ROVA_SANDBOX_ROOT). '
    'cwd must be under the sandbox root. Returns JSON: {stdout, stderr, returncode, duration_sec}.',
    '{"type":"object","properties":{"command":{"type":"string","description":"Shell command string"},"cwd":{"type":"string","description":"Working directory (under ROVA_SANDBOX_ROOT); defaults to sandbox root"},"timeout_sec":{"type":"integer","minimum":1,"maximum":300,"default":30}},"required":["command"]}',
    '{"type":"object","properties":{"stdout":{"type":"string"},"stderr":{"type":"string"},"returncode":{"type":"integer"},"duration_sec":{"type":"number"}}}',
    'rova_agent.tools.shell.bash:BashExecTool',
    true,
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


-- ── 2. file_edit ─────────────────────────────────────────────────────────────

INSERT INTO public.tool_registry
  (name, version, category, description,
   input_schema, output_schema, implementation_path,
   sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
  (
    'file_edit',
    '1.0.0',
    'file',
    'Replace exact text in a file under ROVA_SANDBOX_ROOT. '
    'replace_all=False (default) errors if old_string appears 0 or ≥2 times. '
    'replace_all=True replaces every occurrence.',
    '{"type":"object","properties":{"path":{"type":"string","description":"Absolute file path (under ROVA_SANDBOX_ROOT)"},"old_string":{"type":"string"},"new_string":{"type":"string"},"replace_all":{"type":"boolean","default":false}},"required":["path","old_string","new_string"]}',
    '{"type":"string","description":"ok: replaced N occurrence(s) in <path> — or error: <reason>"}',
    'rova_agent.tools.files.edit:FileEditTool',
    true,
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


-- ── 3. read_file (LangChain FileManagementToolkit) ───────────────────────────

INSERT INTO public.tool_registry
  (name, version, category, description,
   input_schema, output_schema, implementation_path,
   sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
  (
    'read_file',
    '1.0.0',
    'file',
    'Read a file from the sandbox. LangChain ReadFileTool via FileManagementToolkit. '
    'root_dir enforces sandbox at the toolkit level.',
    '{"type":"object","properties":{"file_path":{"type":"string","description":"Path relative to sandbox root"}},"required":["file_path"]}',
    '{"type":"string","description":"File contents as string — or error message"}',
    'langchain_community.tools.file_management.read:ReadFileTool',
    true,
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


-- ── 4. write_file (LangChain FileManagementToolkit) ──────────────────────────

INSERT INTO public.tool_registry
  (name, version, category, description,
   input_schema, output_schema, implementation_path,
   sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
  (
    'write_file',
    '1.0.0',
    'file',
    'Write content to a file in the sandbox. LangChain WriteFileTool via FileManagementToolkit.',
    '{"type":"object","properties":{"file_path":{"type":"string"},"text":{"type":"string"},"append":{"type":"boolean","default":false}},"required":["file_path","text"]}',
    '{"type":"string","description":"Success message — or error message"}',
    'langchain_community.tools.file_management.write:WriteFileTool',
    true,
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


-- ── 5. list_directory (LangChain FileManagementToolkit) ──────────────────────

INSERT INTO public.tool_registry
  (name, version, category, description,
   input_schema, output_schema, implementation_path,
   sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
  (
    'list_directory',
    '1.0.0',
    'file',
    'List files in a sandbox directory. LangChain ListDirectoryTool via FileManagementToolkit.',
    '{"type":"object","properties":{"dir_path":{"type":"string","description":"Directory path relative to sandbox root","default":"."}},"required":[]}',
    '{"type":"string","description":"Newline-separated list of filenames — or error message"}',
    'langchain_community.tools.file_management.list_dir:ListDirectoryTool',
    true,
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


-- ── 6. file_search (LangChain FileManagementToolkit) ─────────────────────────

INSERT INTO public.tool_registry
  (name, version, category, description,
   input_schema, output_schema, implementation_path,
   sandbox_required, auth_required, auth_keys, disabled_at)
VALUES
  (
    'file_search',
    '1.0.0',
    'file',
    'Search for files matching a pattern in the sandbox. LangChain FileSearchTool via FileManagementToolkit.',
    '{"type":"object","properties":{"pattern":{"type":"string","description":"Glob pattern, e.g. *.py"},"dir_path":{"type":"string","description":"Directory to search (under sandbox root)","default":"."}},"required":["pattern"]}',
    '{"type":"string","description":"Newline-separated list of matching paths — or error message"}',
    'langchain_community.tools.file_management.file_search:FileSearchTool',
    true,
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
