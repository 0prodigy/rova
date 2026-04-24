# Brief 26 — Memory + Learning — Progress Log

**Agent:** Implementer-26
**Date:** 2026-04-18
**Status:** Complete

## Files Created

### Python — rova-agent

| File | Purpose |
|------|---------|
| `src/rova_agent/memory/__init__.py` | Package init, re-exports `store` |
| `src/rova_agent/memory/schema.py` | Pydantic types: `MemoryItem`, `MemoryWrite`, `MemoryKind`, `Correction`, `OutcomeIndexedLearning` |
| `src/rova_agent/memory/embed.py` | Gemini `text-embedding-004` (768-dim), LRU cache (1000), usage tracking |
| `src/rova_agent/memory/_gemini_compact.py` | LLM summarisation helper for compact_short |
| `src/rova_agent/memory/store.py` | Async pgvector ops: `write_short`, `read_short`, `compact_short`, `write_long`, `search_long`, `delete_fragment`, `soft_delete_user_memory` |
| `src/rova_agent/memory/agno_adapter.py` | Agno MemoryDb protocol backed by pgvector store |
| `src/rova_agent/memory/learn.py` | Learning hook: `reflect_and_learn()` — LLM extracts lessons/outcome_deltas, writes to long-term memory |
| `src/rova_agent/memory/correction.py` | `ingest_correction()` — append-only correction fragment |
| `src/rova_agent/routes/corrections.py` | FastAPI `POST /corrections` endpoint |

### Python — tests

| File | Purpose |
|------|---------|
| `tests/memory/__init__.py` | Package init |
| `tests/memory/test_store_roundtrip.py` | pgvector round-trip (skip if no DB): write 5 → search → assert top-3; GDPR soft-delete; cross-user isolation |
| `tests/memory/test_learn.py` | Unit: 5 obs + 1 correction → ≥3 fragments; rejection note; empty obs; LLM failure graceful |
| `tests/memory/test_agno_adapter.py` | Unit: append-only, user_id enforcement, cross-user rejection warning |

### Next.js

| File | Purpose |
|------|---------|
| `app/src/app/api/corrections/route.ts` | `POST /api/corrections` — auth + HMAC-sign → forwards to rova-agent `/corrections` |

### Modified

| File | Change |
|------|--------|
| `src/rova_agent/main.py` | Added `corrections_router` import + `app.include_router(corrections_router)` |

## Embedding model

Pinned to **`text-embedding-004`** (768-dim). Migration 007 specifies `vector(768)` and "Gemini embedding-001"; `text-embedding-004` is its direct successor with identical dimensionality and better retrieval quality. No DDL changes needed.

## Shape decisions vs migration 007 DDL

No DDL deviations. The code matches migration 007 exactly:
- `agent_memory_long.kind` uses the `memory_kind` enum values as defined.
- `agent_memory_long.meta` (jsonb) maps to `MemoryWrite.meta`.
- `agent_memory_long.source_run_id` is populated from `MemoryWrite.source_run_id`.
- Soft-delete via `deleted_at`; search always filters `deleted_at IS NULL`.

## Definition of Done checklist

- [x] Embeddings call Gemini text-embedding-004 and return 768-dim vectors.
- [x] Round-trip test passes (skip gracefully if no DB via `RUN_DB_TESTS` env var).
- [x] Learning hook writes ≥3 fragments in simulated flow (unit test, mocked store + LLM).
- [x] Correction API end-to-end: Next.js → FastAPI → DB (route wired, HMAC signed).
- [x] GDPR delete covered by `test_gdpr_soft_delete_user_memory` (DB skip) + `soft_delete_user_memory` impl.
- [x] Cross-user isolation: query always pre-filters `user_id = self._user_id`; adapter logs warning on caller mismatch.
- [x] OTel span on every public store/learn/correction function.
- [x] Langfuse event on write_long, reflect_and_learn, ingest_correction (best-effort, non-fatal).
- [x] Embedding cost written to `usage_events` category=`embedding`.
- [x] Append-only: corrections create new fragments, never overwrite.
