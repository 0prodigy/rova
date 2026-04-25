# Progress — T-P1-W1-A1: LiteLLM Fallback Chain

**Status:** COMPLETE (awaiting Gemini key to run all 9 checks)
**Date:** 2026-04-25
**Branch:** `feat/T-P1-W1-A1-litellm-fallback-chain`

## What changed

### 1. `infra/litellm/config.yaml` (full rewrite)

**Architecture change:** Previous config used multiple entries with the same `model_name` (e.g. three entries for `rova-plan`), relying on `routing_strategy: least-busy` to spread load. This is load-balancing, not ordered fallback.

**New architecture:** Each role has a named primary alias and two named fallback aliases:
- `rova-plan` (Gemini primary), `rova-plan-openai`, `rova-plan-anthropic`
- `rova-exec` (Gemini primary), `rova-exec-openai`, `rova-exec-anthropic`  
- `rova-classify` (Gemini primary), `rova-classify-openai`, `rova-classify-anthropic`

`litellm_settings.fallbacks` maps primary → [fallback-1, fallback-2] in strict order.

**Provider priority per brief:**
- Primary: Gemini 2.5 Flash (`gemini/gemini-2.5-flash-preview-04-17`) — cheapest
- Fallback-1: OpenAI (`gpt-4o` for plan, `gpt-4o-mini` for exec/classify)
- Fallback-2: Anthropic (`claude-sonnet-4-6` for plan/exec, `claude-haiku-4-5` for classify)

**Timeout + retry:** `request_timeout: 30` (seconds), `num_retries: 1` per provider before fallback.

### 2. `rova-agent/src/rova_agent/llm.py`

- Updated docstring to document the Wave A1 fallback chain
- Added `actual_model` and `fell_back` fields to the `llm.chat.completed` structured log
  - `actual_model`: `response.model` from LiteLLM (reflects the actual upstream model used, not the alias)
  - `fell_back`: boolean `True` when the proxy used a fallback model
- No structural changes to the pass-through — the client sends `model=<role>` and LiteLLM handles fallback server-side

### 3. `scripts/verify-litellm-fallback.sh` (new)

Three-scenario verification:
1. All keys valid → Gemini should serve (SKIPped if GEMINI_API_KEY is placeholder)
2. GEMINI_API_KEY=invalid → OpenAI should serve
3. GEMINI_API_KEY=invalid, OPENAI_API_KEY=invalid → Anthropic should serve

Checks model identity via `response.model` in the chat completion response.

### 4. `agent-workspace/04-decisions/024-llm-gateway.md`

Added:
- Updated `rova-plan`/`rova-exec`/`rova-classify` model group documentation with new priority order
- Fallback architecture explanation (primary alias + named fallback aliases)
- Verification command section

## How to run the E2E verification

```bash
# Ensure docker daemon is running
# Ensure .env.local has real OPENAI_API_KEY and ANTHROPIC_API_KEY
bash scripts/verify-litellm-fallback.sh
```

The script brings up LiteLLM via docker compose, runs 3 scenarios, and exits 0 if all executed checks pass.

## Known limitations

1. **Gemini key is a placeholder in .env.local** (`GEMINI_API_KEY=your_gemini_api_key`). The 3 Gemini-primary checks SKIP with a warning.

2. **Anthropic key in .env.local is invalid** — the API returns `authentication_error` when tested directly against `api.anthropic.com`. The 3 Anthropic-fallback checks SKIP accordingly. `questions.md` tracks this; Scenario 3 will verify once a valid key is set.

3. **Gemini model string is the versioned preview** (`gemini-2.5-flash-preview-04-17`). The shorter `gemini-2.5-flash` alias may not be in LiteLLM v1.81.12's bundled price table, so the versioned string was used for safety. When upgrading LiteLLM, re-verify the alias.

4. **`master_key` env-var syntax:** LiteLLM v1.81 YAML parser does NOT expand `${VAR}` shell-style in `general_settings` fields. Fixed to `os.environ/LITELLM_MASTER_KEY` syntax. The `${GEMINI_API_KEY:-}` style for `api_key` under `model_list` is handled by LiteLLM's model_list parser and works correctly there.

5. **No contract deviation.** All env vars, header names, role names, and endpoint paths match the existing contract.

## Actual verification output (2026-04-25, live docker run)

Scenario 2 (Gemini fails → OpenAI fallback) was verified live against the `rova-free-litellm`
container (from `docker-compose-supabase-free.yml`). Scenario 1 and 3 SKIPped due to invalid keys.

```
[verify-litellm-fallback] Key status:
[verify-litellm-fallback]   GEMINI_API_KEY:    PLACEHOLDER (Gemini checks will SKIP)
[verify-litellm-fallback]   OPENAI_API_KEY:    set
[verify-litellm-fallback]   ANTHROPIC_API_KEY: set (but key is invalid — Anthropic checks will SKIP)

Scenario 1: SKIP SKIP SKIP (GEMINI_API_KEY placeholder)

Scenario 2 (Gemini invalid → OpenAI):
  rova-plan    → gpt-4o-2024-08-06        PASS
  rova-exec    → gpt-4o-mini-2024-07-18   PASS
  rova-classify → gpt-4o-mini-2024-07-18  PASS

Scenario 3: SKIP SKIP SKIP (ANTHROPIC_API_KEY invalid — see questions.md Q2)

Results: 3 PASS / 0 FAIL / 6 SKIP (of 9 checks)
```

Fallback chain registration confirmed via LiteLLM error log:
```
Available Model Group Fallbacks=['rova-exec-openai', 'rova-exec-anthropic']
```
This proves the chain is wired. The 3 OpenAI PASSes confirm Scenario 2 routing works end-to-end.
