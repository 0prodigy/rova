# T-P1v3-B4 Progress — Memory + Skill Tools

**Ticket:** T-P1v3-B4 — Tools: memory + skill recall  
**Branch:** `feat/T-P1v3-B4-memory-tools`  
**Status:** COMPLETE (2 commits)

---

## What Changed

### New files
- `rova-agent/src/rova_agent/embeddings.py` — LangChain `OpenAIEmbeddings` singleton (text-embedding-3-small, 1536-dim). Routes through LiteLLM proxy when `OPENAI_BASE_URL` is set. Lazy API key check — error at call time, not import time.
- `rova-agent/src/rova_agent/tools/memory/__init__.py` — Package with 4 tool exports
- `rova-agent/src/rova_agent/tools/memory/search.py` — `MemorySearchTool` (pgvector cosine on `agent_memory_long`)
- `rova-agent/src/rova_agent/tools/memory/write.py` — `MemoryWriteTool` (INSERT into `agent_memory_long` + usage event)
- `rova-agent/src/rova_agent/tools/memory/skill_recall.py` — `SkillRecallTool` (UNION `skill_library` + `cross_user_skills`)
- `rova-agent/src/rova_agent/tools/memory/skill_promote.py` — `SkillPromoteTool` (service-role write to `cross_user_skills`)
- `rova-agent/tests/tools/test_b4.py` — 17 tests, all mocked (no live DB), all passing
- `infra/supabase/migrations/029_memory_1536_and_observation_kind.sql` — widen `agent_memory_long` to 1536-dim, add 'observation' enum
- `infra/supabase/migrations/030_register_b4_tools.sql` — upsert 4 rows in `tool_registry`
- `scripts/smoke-b4-memory.sh` — 4-step smoke test

### Modified files
- `rova-agent/src/rova_agent/tools/__init__.py` — B4 imports + TOOLS append (count: 23→27)
- `rova-agent/pyproject.toml` — added `langchain-openai>=0.3,<1` + restored B3 deps
- `rova-agent/uv.lock` — updated (langchain-openai 0.3.34 pinned)
- `scripts/run-user-flow.sh` — step 11c: B4 smoke
- `scripts/build.sh` — B4 tool registration smoke in build

---

## How to Run the E2E

### Unit tests (no live deps):
```bash
cd rova-agent && uv run pytest tests/tools/test_b4.py -v
```

### Smoke test (tool registration only, no DB):
```bash
SKIP_DB=1 OPENAI_API_KEY=sk-test bash scripts/smoke-b4-memory.sh
```

### Smoke test (full, with live DB):
```bash
# Requires migrations 029+030 applied, a profiles row, OPENAI_API_KEY set
ROVA_TEST_USER_ID=<uuid> bash scripts/smoke-b4-memory.sh
```

---

## Contract Deviations (Documented — Planner Awareness Required)

| Deviation | Reason | Impact |
|-----------|--------|--------|
| `agent_memory_long` widened from `vector(768)` to `vector(1536)` in migration 029 | Task brief specifies OpenAIEmbeddings (1536-dim) for MemorySearchTool/MemoryWriteTool; cannot insert 1536-dim into 768-dim column | Migration 029 NULLs existing embedding values. Re-embed job required for any existing rows before semantic search works on them. New rows embed correctly. |
| `metadata` arg → `meta` DB column | Migration 007 uses `meta` (not `metadata`) as the column name | Transparent to callers — the tool maps arg `metadata` to DB column `meta` |
| `kind="observation"` default added to `memory_kind` enum | Migration 007 enum did not include `'observation'` | Migration 029 adds `ALTER TYPE memory_kind ADD VALUE 'observation'` |
| `SkillPromoteTool` uses direct asyncpg connection with `SET LOCAL ROLE = service_role` | `cross_user_skills` is write-only-by-service-role; regular user connection is RLS-blocked | Service-role elevation is per-connection and per-transaction. Planner should verify this works on their Supabase setup (may require superuser grants). |

---

## Known Limitations

1. `SkillPromoteTool` re-embeds the scrubbed text on promotion. If OPENAI_API_KEY is unavailable, the tool fails gracefully with an error JSON.
2. Usage events for embedding calls require a live DB pool. In tests (mocked), the `_record_embedding_usage` call is patched. In production, cost events are best-effort (logged via structlog if DB insert fails).
3. Migration 029 NULLs existing 768-dim embeddings in `agent_memory_long`. Old memories won't return results in semantic search until re-embedded. The re-embed Inngest job is not part of this ticket.
4. `SET LOCAL ROLE = service_role` in SkillPromoteTool requires the DATABASE_URL user to have ROLE SET permission. On Supabase, the `postgres` superuser has this. On custom Postgres, a grant may be needed.
