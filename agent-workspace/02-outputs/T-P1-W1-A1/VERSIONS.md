# VERSIONS.md — T-P1-W1-A1 LiteLLM Fallback Chain

| Package / Image | Version Pinned | Date | Reason |
|----------------|---------------|------|--------|
| `litellm/litellm` (Docker) | `v1.81.12-stable.patch.2` | 2026-04-25 | Already pinned in docker-compose.yml per ADR-024; no upgrade needed for this ticket |
| `gemini-2.5-flash-preview-04-17` (model) | Versioned preview string | 2026-04-25 | Latest stable Gemini 2.5 Flash available via `gemini/` provider in LiteLLM v1.81. Non-preview stable alias `gemini-2.5-flash` not yet in v1.81's bundled price table; versioned string verified via LiteLLM docs |
| `gpt-4o` / `gpt-4o-mini` (model) | Current stable | 2026-04-25 | Standard OpenAI model aliases; version pinned server-side by OpenAI |
| `claude-sonnet-4-6` / `claude-haiku-4-5` (model) | Current stable | 2026-04-25 | These aliases confirmed in LiteLLM model registry; `claude-haiku-4-5` was already in prior config |
