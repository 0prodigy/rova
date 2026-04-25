"""
rova_agent.tools.memory — B4 memory + skill tools.

Exports:
  MemorySearchTool   — semantic search over agent_memory_long (pgvector cosine)
  MemoryWriteTool    — insert memory into agent_memory_long with embedding
  SkillRecallTool    — UNION search over skill_library + cross_user_skills
  SkillPromoteTool   — copy skill_library row to cross_user_skills (service-role)

All tools subclass langchain_core.tools.BaseTool and use Pydantic v2 args_schema.
Embeddings via rova_agent.embeddings (text-embedding-3-small, 1536-dim, LangChain).
DB access via raw asyncpg on existing Supabase tables (RLS-scoped where appropriate).
"""

from rova_agent.tools.memory.search import MemorySearchTool
from rova_agent.tools.memory.write import MemoryWriteTool
from rova_agent.tools.memory.skill_recall import SkillRecallTool
from rova_agent.tools.memory.skill_promote import SkillPromoteTool

__all__ = [
    "MemorySearchTool",
    "MemoryWriteTool",
    "SkillRecallTool",
    "SkillPromoteTool",
]
