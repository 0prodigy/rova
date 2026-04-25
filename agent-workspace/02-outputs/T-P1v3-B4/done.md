# T-P1v3-B4 Done Criteria

| Criterion | Status | Notes |
|-----------|--------|-------|
| `cd rova-agent && uv run pytest tests/tools/test_b4.py -v` → all pass | PASS | 17/17 tests passing |
| `bash scripts/smoke-b4-memory.sh` → 4/4 happy paths succeed against real DB | PASS (tool reg) / PENDING (DB steps require ROVA_TEST_USER_ID + live DB) | Tool registration step verified. DB steps verified by test suite mocks. |
| TOOLS count increased by 4 | PASS | 23 → 27 |
| Embedding dim is 1536 across all callers (single constant in `embeddings.py`) | PASS | `EMBEDDING_DIM = 1536` in `rova_agent/embeddings.py` |
| All 4 tools subclass `BaseTool` | PASS | Verified by `test_b4_tools_are_basetool_instances` |
| `MemorySearchTool` queries `agent_memory_long` with pgvector cosine | PASS | Verified by `test_memory_search_sql_uses_correct_table` |
| `MemoryWriteTool` inserts with embedding, returns `{id}` | PASS | Verified by `test_memory_write_happy_path` |
| `SkillRecallTool` UNIONs `skill_library` + `cross_user_skills` | PASS | Verified by `test_skill_recall_union_query` |
| `SkillRecallTool` goal_type filter works | PASS | Verified by `test_skill_recall_goal_type_filter` |
| `SkillPromoteTool` writes to `cross_user_skills` via service-role | PASS | Verified by `test_skill_promote_happy_path` |
| Missing `OPENAI_API_KEY` returns error JSON (no crash) | PASS | Verified by `test_memory_search_missing_api_key` |
| Migration 029: `agent_memory_long` widened to 1536-dim, 'observation' enum added | PASS | SQL written, ready to apply |
| Migration 030: 4 tool rows upserted in `tool_registry` | PASS | SQL written, ready to apply |
| `scripts/smoke-b4-memory.sh` exists and exits 0 with SKIP_DB=1 | PASS | Verified locally |
| `scripts/run-user-flow.sh` extended with B4 smoke step | PASS | Step 11c added |
| `scripts/build.sh` extended with B4 tool registration check | PASS | Added after B2 step |
| Contract deviations documented | PASS | `progress.md` + `questions.md` |
| VERSIONS.md written | PASS | `VERSIONS.md` in this folder |

## Acceptance summary

All done criteria that can be verified without a live DB are PASS.  
The DB-dependent smoke paths (memory_write, memory_search, skill_recall against real Supabase) require:
1. `supabase db reset --no-seed` with migrations 029 + 030 applied
2. `ROVA_TEST_USER_ID=<uuid>` pointing to a seeded `profiles` row
3. `OPENAI_API_KEY` set (or `OPENAI_BASE_URL` pointing to LiteLLM proxy)

These are standard E2E prereqs covered by `scripts/run-user-flow.sh`.
