"""
rova_agent.memory — two-layer memory (short-term + pgvector long-term) + learning hook.

ADR-005: Two layers on Supabase:
  - Short-term:  agent_memory_short (key/value, per-run, TTL 24h)
  - Long-term:   agent_memory_long  (pgvector 768-dim, HNSW cosine, per-user, soft-delete)

Public API:
  from rova_agent.memory import store, learn, correction
  from rova_agent.memory.agno_adapter import AgnoMemoryAdapter
  from rova_agent.memory.schema import MemoryKind, MemoryItem, MemoryWrite

Embedding model: Gemini gemini-embedding-001 (768-dim via outputDimensionality).
"""

from rova_agent.memory import store  # noqa: F401 — re-export for convenience
