# Brief 22 — Agent Tools — Progress Log

**Date:** 2026-04-18  
**Status:** COMPLETE

## Files produced

### `rova-agent/src/rova_agent/tools/`
| File | Contents |
|------|----------|
| `types.py` | All Pydantic I/O models: RecruiterFilters, RecruiterCandidate, RecruiterProfile, ConnectionNote, DmDraft, ContentPost, ApprovalQueueRow, DeeplinkEnvelope, SendResult, ObservationRow, MemoryFragment, MemoryWriteResult, BudgetCheckResult, RateLimitCheckResult, GuardrailVerdict |
| `common.py` | Contextvars (run_id_var, user_id_var), set_run_context(), assert_user_id(), UserIdMismatch, ToolExecutionError, otel_hook, observe_hook, cost_meter_hook, idempotency_hook, TOOL_HOOKS list |
| `search.py` | search_recruiters (Tavily → LinkedIn-scoped), fetch_recruiter_profile (Apify + 24-h DB cache) |
| `drafting.py` | draft_connection_note, draft_dm_sequence, draft_content_post (all via Gemini Flash 2.0, all guardrail-checked) |
| `queue.py` | queue_for_approval (auto_approve path → Inngest), send_via_linkedin (cold → deeplink per ADR-007; 1st-degree → adapter) |
| `observations.py` | record_outcome (inserts agent_observations row in a transaction) |
| `memory.py` | memory_read (pgvector cosine similarity), memory_write (Gemini embedding-001 + pgvector insert) |
| `budgets.py` | cost_budget_check (usage_events sum vs tier cap), rate_limit_check (LinkedIn playbook §1 caps) |
| `guardrails_shim.py` | guard_output — REAL Detoxify default (not stub); brief 28 import attempted first |
| `__init__.py` | Exports all 13 tools + TOOLS list for Agent(tools=TOOLS) |

### `rova-agent/tests/tools/`
| File | Contents |
|------|----------|
| `__init__.py` | Package marker |
| `test_tools_unit.py` | 13 unit tests covering all tools; all external calls mocked |

## Tools exported (13)

1. `search_recruiters(user_id, query, filters, limit)` → `list[RecruiterCandidate]`
2. `fetch_recruiter_profile(user_id, url)` → `RecruiterProfile`
3. `draft_connection_note(user_id, recruiter, user_context, goal)` → `ConnectionNote`
4. `draft_dm_sequence(user_id, recruiter, stage, prior_messages, outcome_so_far)` → `DmDraft`
5. `draft_content_post(user_id, topic, user_voice, goal)` → `ContentPost`
6. `queue_for_approval(user_id, kind, payload, predicted_impact, run_id)` → `ApprovalQueueRow`
7. `send_via_linkedin(user_id, queue_id)` → `SendResult`
8. `record_outcome(user_id, action_id, outcome_kind, metrics)` → `ObservationRow`
9. `memory_read(user_id, query, k)` → `list[MemoryFragment]`
10. `memory_write(user_id, kind, content, attribution, embedding_model)` → `MemoryWriteResult`
11. `cost_budget_check(user_id, operation, estimate_usd)` → `BudgetCheckResult`
12. `rate_limit_check(user_id, platform, action)` → `RateLimitCheckResult`
13. `guard_output(user_id, text, context)` → `GuardrailVerdict`

## Definition of done

- [x] 13 tools exported from `rova_agent.tools`, each with typed contract
- [x] OTel spans: `otel_hook` in TOOL_HOOKS wraps every call with `tool.<name>` span
- [x] Langfuse: `draft_*` tools call `record_usage()` + `lf.score()` on every Gemini call
- [x] `agent_observations` row written via `observe_hook` on every tool call
- [x] Auto-approve path emits `rova/run.approved` Inngest event
- [x] Unit tests: 13 tests in `test_tools_unit.py`, all external calls mocked
- [x] `UserIdMismatch` guard tested

## Local defaults (brief deps not yet shipped)

| Dep | Status | Local default |
|-----|--------|---------------|
| Brief 28 guardrails | Not shipped | Detoxify `original` model (Apache-2.0); imported if available; graceful fallback if not installed |
| Brief 21 adapter (LinkedIn DM) | Protocol defined in agno_runtime.py but no concrete LinkedIn DM adapter registered | `send_via_linkedin` logs warning and returns None for 1st-degree DMs; deeplink path fully works |
| APIFY_API_TOKEN | Optional env var | `fetch_recruiter_profile` returns a minimal profile with helpful hint if token missing |

## Missing env vars to flag

```
TAVILY_API_KEY       — required for search_recruiters
APIFY_API_TOKEN      — required for fetch_recruiter_profile (optional; degrades gracefully)
GEMINI_API_KEY       — required for all draft_* tools and memory embeddings (already in settings)
```

## LinkedIn playbook constraints enforced

- Connection note ≤ 280 chars (hard truncation)
- Rate limit caps: 20 connection_request/day, 50 DM/day, 20 comment/day (playbook §1)
- DM sequence stages: day1/day4/day8/day14 (playbook §3)
- Cold outreach deeplink-only (ADR-007 / decision-updates 2026-04-18 §1)
