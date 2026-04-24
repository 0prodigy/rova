# ADR-026 — Memory & knowledge store

**Status:** ACCEPTED — 2026-04-25.
**Owner:** rova-planner.
**Depends on research:** `agent-memory-knowledge.md`, `karpathy-doctrine.md`.

## Context
Two requirements: (1) strict per-user private memory (GDPR-deletable, RLS-enforced); (2) cross-user shared knowledge and skills, safely promoted. Karpathy doctrine favours LLM-maintained markdown wikis over raw RAG for narrative continuity — keep both: wiki for narrative, pgvector for retrieval.

## Decision
**Dual-store per scope: Supabase Storage markdown (narrative) + Supabase pgvector IVFFlat (retrieval). Strict scope separation between `user_*` (private) and `shared_*` (cross-user).**

### User-private layer
- **Tables:**
  - `user_memory_short` — per-run working memory, auto-purged on run close. (Keep existing `agent_memory_short`; rename migration deferred.)
  - `user_memory_long` — long-term per-user facts/corrections/preferences. `embedding vector(768)`, IVFFlat index with `lists = max(100, rows/1000)`, **metadata pre-filter on `user_id` before ANN**. (Keeps existing `agent_memory_long` shape; rename migration deferred.)
- **Narrative store:** per-user markdown files in Supabase Storage bucket `user-memory-wiki` under `users/<user_id>/`. Each run appends a dated section; weekly `compactor` tool rewrites the wiki LLM-style (Karpathy wiki pattern). RLS on bucket enforces owner-only.
- **Retrieval:** `memory.get(query, user_id)` tool pulls top-K from pgvector *filtered on `user_id`* (never global) plus the relevant wiki sections.
- **Privacy:** RLS on every table forbids reads across users. GDPR delete cascades from `profiles` → both stores + bucket folder.

### Shared (cross-user) layer
- **Tables:**
  - `shared_knowledge` — facts, playbooks, distilled lessons. pgvector IVFFlat. No `user_id` column; instead `source_run_ids uuid[]` (for audit).
  - `shared_skills` — registered reusable scripts (see ADR-027).
- **Narrative store:** `shared-wiki` bucket (read-any-authenticated, write-only-service-role). LLM-maintained playbooks per goal-type, per platform, etc.
- **Promotion gate** (runs on a schedule in the learning workflow):
  1. Candidate artifact from a user's memory.
  2. At least **3 concordant artifacts** across distinct users (vector-similar + LLM-judged "same lesson").
  3. **PII scrub pass** (LLM + regex) strips names, emails, phone, URLs with PII segments, and any identifier tokens.
  4. **Moderator LLM** (strict role prompt) approves or rejects. Rejections logged, never auto-retried.
  5. On approval, an entry is inserted into `shared_knowledge` with `source_run_ids` cleared of user-identifying context, and the wiki is re-compacted.
- **No user data ever lands in shared stores un-scrubbed.** The scrub pipeline is the only write path; direct writes to shared tables are service-role only and logged.

### HNSW vs IVFFlat
- IVFFlat chosen over HNSW because of the pgvector metadata-filter bug (llama_index#9519) — HNSW pre-filtering currently loses recall badly. IVFFlat + explicit `WHERE user_id = $1` pre-filter is correct and fast at our scale.
- Revisit when pgvector 0.8+ HNSW filtering matures.

## Alternatives considered
1. **Mem0 / Letta / Zep hosted.** Rejected — core-path invariant forbids paid SaaS on required path. Patterns studied; we copy fact-extraction and memory-block ideas with attribution, we do not run the services.
2. **Raw RAG only (no narrative wiki).** Rejected — Karpathy doctrine: wikis compound, embeddings don't; wikis give the next session "what we learned last time" in one read instead of K chunks.
3. **File-only (no vector).** Rejected — retrieval quality on long-tail facts needs ANN.

## Consequences
- Migration pack (T-P1-memory): rename existing `agent_memory_*` → `user_memory_*`, create `shared_knowledge` + `shared_skills` (latter owned by ADR-027), add the two Storage buckets with policies, add the IVFFlat indexes.
- Every agent tool that reads memory takes a `scope: "user" | "shared"` arg. Mixing scopes in a single query is forbidden by the tool dispatcher.
- Wiki compaction is itself an LLM job → metered through ADR-024 gateway, budget-capped, role `rova-classify` for compaction + `rova-exec` for rewrite.
- GDPR delete path is exercised by an E2E test in the memory wave.

## References
- `agent-workspace/05-research/agent-memory-knowledge.md`
- `agent-workspace/05-research/karpathy-doctrine.md`
- pgvector IVFFlat tuning guide: https://github.com/pgvector/pgvector
- llama_index#9519 (HNSW filter regression)
