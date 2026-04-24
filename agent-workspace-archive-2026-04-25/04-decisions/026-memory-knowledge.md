# ADR-026 — Memory & knowledge store

**Status:** STUB.
**Owner:** rova-planner.
**Depends on research:** `agent-memory-knowledge.md`, `karpathy-doctrine.md`.

## Context
Two layers required: (1) user-private memory (strict RLS, GDPR-deletable); (2) shared cross-user knowledge + skills, promoted via concordance + PII scrub + moderator LLM. Karpathy doctrine favours LLM-maintained markdown wikis over raw RAG — keep both: wiki for narrative memory, pgvector for retrieval.

## Options considered
1. **pgvector (IVFFlat + metadata pre-filter) + LLM Wiki markdown in Supabase Storage.** Research-preferred.
2. **Mem0 / Letta / Zep hosted** — some paid; violate core-path invariant or add runtime deps.
3. **pgvector HNSW** — rejected per `llama_index#9519` metadata-filter bug.

## Decision
TBD. Preferred: option 1.

## Consequences
TBD.

## References
- `agent-workspace/05-research/agent-memory-knowledge.md`
- `agent-workspace/05-research/karpathy-doctrine.md`
