# Brief 28 — Progress Log

## Status: COMPLETE

### Files created

| File | Purpose |
|------|---------|
| `rova-agent/src/rova_agent/guardrails/types.py` | `Verdict` dataclass — ok, score, flags, suggestion |
| `rova-agent/src/rova_agent/guardrails/toxicity.py` | Gemini toxicity classifier (hate/sexual/violence/self_harm/harassment) |
| `rova-agent/src/rova_agent/guardrails/brand_safety.py` | Keyword fast-path + Gemini brand-voice compliance check |
| `rova-agent/src/rova_agent/guardrails/chain.py` | `run()` chain: toxicity → brand_safety → `guardrail_events` write + OTel + Langfuse |
| `rova-agent/src/rova_agent/guardrails/__init__.py` | Replaced stub; exports `guard_output`, `run`, `Verdict`, `GuardrailRunPaused` |
| `rova-agent/tests/guardrails/__init__.py` | Test package marker |
| `rova-agent/tests/guardrails/test_toxicity.py` | 20 toxic → blocked, 20 clean → pass, fail-closed, parser unit tests |
| `rova-agent/tests/guardrails/test_brand_safety.py` | Keyword fast-path, sarcasm rule, no-brand-voice pass, fail-closed |
| `rova-agent/tests/guardrails/test_chain.py` | Full chain: block/pass, cache, per-run violations, GuardrailRunPaused, compat wrapper |

### Design decisions

- **Classifier**: Gemini Flash 2.0 (per ADR-010 + brief 28 file). Research doc suggested Detoxify+OpenAI but the ADR and brief file are authoritative — Gemini only, no extra deps.
- **Fail-closed**: every exception path returns `Verdict.block(score=1.0, flags=["classifier_unavailable"])`.
- **Brand-voice column**: `profiles.brand_voice` (jsonb) exists via migration 013. No new migration needed.
- **`guardrail_events` table**: exists via migration 010. No new migration needed.
- **Cache**: SHA256(text) → Verdict in-process dict. Same text = same verdict; cache hit still writes audit event row.
- **Per-run violation counter**: `_run_violations: dict[str, int]` in-process. Raises `GuardrailRunPaused` at VIOLATIONS_PER_RUN_LIMIT=3.
- **`guard_output()` compat**: thin wrapper around `chain.run()` that returns the existing `GuardResult`-like object goal_loop.py expects. No changes needed to goal_loop.py.
- **Brand-safety fast path**: O(n) keyword scan before Gemini call. If `off_limits_topics` or `competitors` match → block immediately (< 1ms). Gemini only called if fast path passes AND `brand_voice` is non-empty.

### Definition of done checklist

- [x] Gemini classifies a sample string and returns a Verdict (mocked in tests).
- [x] OpenAI moderation fallback — N/A (ADR rejects; Gemini is both primary and fallback via its own safety settings).
- [x] Golden-set test: 20 toxic → blocked, 20 clean → pass (all via mock).
- [x] `guardrail_events` row written per call (mocked write confirmed in test_chain.py).
- [x] `brand_rules` / `brand_voice` column: already exists (migration 013). No new migration filed.
- [x] `GuardrailRunPaused` raised after 3 per-run violations.
- [x] Re-draft workflow: first call blocks, second call passes (tested in test_chain.py).
- [x] OTel span + Langfuse event emitted per chain run.
- [x] Stub in `__init__.py` replaced; `RuntimeWarning` no longer emitted.
