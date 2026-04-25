# T-P1v3-B4 — Package Versions

| Package | Version | Date | Notes |
|---------|---------|------|-------|
| langchain-openai | 0.3.34 | 2026-04-25 | Latest stable at install time. Used for OpenAIEmbeddings (text-embedding-3-small, 1536-dim). |
| langchain-core | 1.3.2 | 2026-04-25 | Pre-existing transitive dep; provides BaseTool. |
| openai | 2.32.0 | 2026-04-25 | Updated from 1.109.1 by langchain-openai dependency resolution. |
| tiktoken | 0.12.0 | 2026-04-25 | New transitive dep from langchain-openai (tokenizer for embedding cost estimation). |
| regex | 2026.4.4 | 2026-04-25 | New transitive dep from tiktoken. |

## Embedding model
- **Model:** `text-embedding-3-small`
- **Dimension:** 1536
- **Provider:** OpenAI (or LiteLLM proxy when `OPENAI_BASE_URL` is set)
- **Tables:** `agent_memory_long` (widened in migration 029), `skill_library`, `cross_user_skills`
