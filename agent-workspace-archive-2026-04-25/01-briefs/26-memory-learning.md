# Brief 26 — Memory + Learning (Agno PgMemory + Supabase pgvector, correction ingest)

## Model + thinking level
Sonnet.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/12-data-model.md` (migrations 007 + 014)
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/005-memory-layer.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/11-agent-runtime.md` §8
- **Required:** `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/agno-production-patterns-2026.md` §3, §4

## OSS inspiration
- Agno cookbook `cookbook/11_memory/` — user memory patterns.
- Agno source `agno.memory.*` — the Memory interface we'll adapt against.
- `langchain-ai/social-media-agent/src/utils/memory.ts` — reflection prompt structure.

## Scope
1. `rova_agent/memory/schema.py` — Pydantic `MemoryItem` (id, kind, content, metadata, score?, created_at).
2. `rova_agent/memory/store.py` — async API over Supabase service role:
   - `write_short(run_id, user_id, content, metadata)` — writes to `agent_memory_short`. (Agno's session message history covers conversation-level short memory; this table is for structured short-term facts we want searchable.)
   - `read_short(run_id, limit=5)`.
   - `compact_short(run_id)` — LLM summarise.
   - `write_long(user_id, goal, kind, content, metadata={}, source_run_id=None)` — embed via `embed.py`, upsert into `agent_memory_long`.
   - `search_long(user_id, query, goal=None, top_k=5, kinds=None)` — pgvector HNSW cosine, filter `deleted_at IS NULL`.
   - `soft_delete_user_memory(user_id)` — GDPR forget-me.
3. `rova_agent/memory/embed.py` — `embed(text) -> list[float]` via Gemini embedding-001 REST; LRU 1000 by content hash.
4. `rova_agent/memory/agno_adapter.py` — implements the Agno Memory interface by delegating to `store.py`, so `Agent(memory=AgnoMemoryAdapter(...), add_memory_references=True)` pulls our long-term memory into prompts.
5. `rova_agent/memory/learn.py` — `reflect_and_learn(run_id, user_id, goal)`: pull observations + outcomes; LLM reflection using `reflect/learn.md`; write lessons + preferences to `agent_memory_long`.
6. `rova_agent/memory/correction.py` — `ingest_correction(approval_id)`: compute edit delta; write to `approval_queue.edit_delta`; create `agent_memory_long` kind=`correction`.

## Out of scope
- UI for viewing memory (settings page in brief 31/33).
- Cross-goal memory migration.

## Files to create/modify
- NEW `rova-agent/src/rova_agent/memory/__init__.py`
- NEW `rova-agent/src/rova_agent/memory/schema.py`
- NEW `rova-agent/src/rova_agent/memory/store.py`
- NEW `rova-agent/src/rova_agent/memory/embed.py`
- NEW `rova-agent/src/rova_agent/memory/agno_adapter.py`
- NEW `rova-agent/src/rova_agent/memory/learn.py`
- NEW `rova-agent/src/rova_agent/memory/correction.py`
- NEW `rova-agent/tests/memory/test_store_roundtrip.py`
- NEW `rova-agent/tests/memory/test_learn.py`
- NEW `rova-agent/tests/memory/test_agno_adapter.py`

## Contract
- All writes via service role + explicit `user_id` filter.
- Vector search filters `deleted_at IS NULL`.
- Embedding cost written to `usage_events` category=`embedding`.
- `soft_delete_user_memory` enqueues 30-day Inngest hard-delete event.
- `AgnoMemoryAdapter` must not read `agno_memories` and `agent_memory_long` in the same query — they are distinct stores; agents see a unified surface via the adapter.

## Definition of done
- [ ] Round-trip test: write 5 lessons, search for related query, top 3 contain the right ones.
- [ ] Learn path: fake run with 10 observations → ≥2 `lesson` rows.
- [ ] Correction path: before/after text written; vector search returns correction for similar draft.
- [ ] GDPR soft-delete flips `deleted_at` and removes from search.
- [ ] `AgnoMemoryAdapter` returns memory references inside a mock `Agent.run()` prompt.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/26-memory-learning/log.md`
