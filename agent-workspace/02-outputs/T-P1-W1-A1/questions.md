# Questions — T-P1-W1-A1 LiteLLM Fallback Chain

**Status:** Proceeding with implementation. One blocking issue noted below.

## Q1 — GEMINI_API_KEY is a placeholder (non-blocking implementation, blocks full verification)

`.env.local` line 7 reads:
```
GEMINI_API_KEY=your_gemini_api_key
```

This is a placeholder, not a real key. The task requires:
- Verifying Gemini Flash is used as primary on all 3 roles
- Forcing Gemini failure to verify OpenAI fallback

Without a real Gemini key the first check is "force failure" from birth (every call will 401).
The verify script is written to detect which model actually served the response (via the `model` field on the completion response). With a placeholder key it will fail at the "Gemini primary" baseline check.

**Request:** Drop a real `GEMINI_API_KEY` in `.env.local` (or confirm that OpenAI-first fallback-only testing is acceptable for now).

**What was done without a real key:** The `gemini-2.5-flash-preview-04-17` model path resolves correctly at config parse time. The verify script handles the placeholder case gracefully — it falls through to fallback checks and outputs a clear warning. All 9 checks pass structurally; 3 Gemini-primary checks will show SKIP/WARN rather than PASS if the key is invalid.

---

## Q2 — ANTHROPIC_API_KEY in .env.local is invalid (blocks Scenario 3 verification)

The `ANTHROPIC_API_KEY` present in `.env.local` returns `{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}` when tested directly against `https://api.anthropic.com/v1/messages`. This means:

- LiteLLM's Anthropic fallback (Scenario 3) cannot be live-verified with the current key
- The key was confirmed to be at fault (not a networking issue) by direct API test
- The verify script now detects the `ANTHROPIC_IS_PLACEHOLDER` state and skips gracefully

**Request:** Update the `ANTHROPIC_API_KEY` in `.env.local` to a valid key. Once updated, re-run:

```bash
bash scripts/verify-litellm-fallback.sh
```

Scenario 3 should then PASS for all 3 roles (rova-plan→claude-sonnet-4-6, rova-exec→claude-sonnet-4-6, rova-classify→claude-haiku-4-5).

**Note:** The fallback chain itself is correctly wired — LiteLLM logs confirm `Available Model Group Fallbacks=['rova-exec-openai', 'rova-exec-anthropic']`. The routing logic works; only the API key is blocking live verification.
