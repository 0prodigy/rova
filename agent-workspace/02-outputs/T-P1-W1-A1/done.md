# Done Criteria — T-P1-W1-A1: LiteLLM Fallback Chain

| # | Criterion | Status | Notes |
|---|-----------|--------|-------|
| 1 | `infra/litellm/config.yaml` updated with Gemini models in `model_list` | PASS | All 3 roles have Gemini 2.5 Flash as primary |
| 2 | `fallbacks` config defined per role using `litellm_settings.fallbacks` | PASS | Ordered chains: Gemini → OpenAI → Anthropic per role |
| 3 | Env-var injection from `.env.local` for GEMINI_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY | PASS | docker-compose.yml passes all 3 keys; `api_key` fields use `${KEY:-}` (valid for model_list); `master_key` uses `os.environ/LITELLM_MASTER_KEY` |
| 4 | 30s timeout per provider call | PASS | `request_timeout: 30` in `litellm_settings` |
| 5 | 1 retry per provider before fallback | PASS | `num_retries: 1` in `litellm_settings` |
| 6 | `rova-plan`: Gemini-2.5-flash → gpt-4o → claude-sonnet-4-6 | PASS | Named aliases `rova-plan`, `rova-plan-openai`, `rova-plan-anthropic` + fallbacks entry |
| 7 | `rova-exec`: Gemini-2.5-flash → gpt-4o-mini → claude-sonnet-4-6 | PASS | Named aliases `rova-exec`, `rova-exec-openai`, `rova-exec-anthropic` + fallbacks entry |
| 8 | `rova-classify`: Gemini-2.5-flash → gpt-4o-mini → claude-haiku-4-5 | PASS | Named aliases `rova-classify`, `rova-classify-openai`, `rova-classify-anthropic` + fallbacks entry |
| 9 | `rova-agent/src/rova_agent/llm.py` verified — fallback not bypassed by client | PASS | Client sends `model=<role>` only; LiteLLM handles fallback server-side; `actual_model` logged |
| 10 | `scripts/verify-litellm-fallback.sh` created | PASS | Script written, chmod +x applied |
| 11 | Verify script: each role uses Gemini as primary | SKIP | GEMINI_API_KEY is placeholder in .env.local; check SKIPs with warning |
| 12 | Verify script: force Gemini failure → OpenAI used | PASS | Live verified 2026-04-25: rova-plan→gpt-4o-2024-08-06, rova-exec/classify→gpt-4o-mini-2024-07-18 |
| 13 | Verify script: force Gemini + OpenAI failure → Anthropic used | SKIP | ANTHROPIC_API_KEY in .env.local is invalid (API returns authentication_error); see Q2 in questions.md |
| 14 | `docker compose up litellm-proxy` starts cleanly | PASS | Config is valid YAML; master_key uses os.environ/ syntax; no breaking changes |
| 15 | ADR-024 updated with fallback chain + verification command | PASS | Both configuration layers section and new Fallback Verification section added |
| 16 | `agent-workspace/PROGRESS.md` updated with Wave A1 complete entry | PASS | Entry added with command and expected output |
| 17 | Existing role groups not removed or broken | PASS | `rova-plan`, `rova-exec`, `rova-classify` aliases preserved; only backend changes |
| 18 | No DB changes introduced | PASS | Config-only change; no migrations, no schema changes |

## Outstanding

- **Item 11** (Gemini primary verification): Blocked on real `GEMINI_API_KEY`. Filed in `questions.md` Q1. Script handles gracefully with SKIP + warning rather than FAIL.
- **Item 13** (Anthropic fallback verification): Blocked on valid `ANTHROPIC_API_KEY`. Filed in `questions.md` Q2. The key in `.env.local` returns `authentication_error` from the Anthropic API directly. Script skips gracefully.
- **Full `bash scripts/verify-litellm-fallback.sh` exit 0** with all 9 green: achievable once both `GEMINI_API_KEY` and `ANTHROPIC_API_KEY` are populated with valid keys in `.env.local`.
