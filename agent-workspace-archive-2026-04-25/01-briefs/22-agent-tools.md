# Brief 22 — Agent Tools (Agno `@tool`: Search, Scrape, Zernio, Memory, Approval, Guardrail, LLM)

## Model + thinking level
Sonnet.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/11-agent-runtime.md` §5
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/15-observability.md`
- **Required:** `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/agno-production-patterns-2026.md` §6
- Brief 21 outputs (adapter + provider surface)
- Brief 26 outputs (memory API)
- Brief 28 outputs (guardrail API)

## OSS inspiration
- Agno cookbook `cookbook/91_tools/` + `cookbook/02_agents/custom_tools` — canonical `@tool` usage.
- `langchain-ai/social-media-agent/src/agents/shared/tools/` — shape of tool functions (concepts only; rewritten with `agno.tools.tool`).
- Tavily + Firecrawl Python examples.

## Scope
Implement Agno-decorated Python tools in `rova_agent/tools/`. Every tool:
- Decorated with `@tool(...)` from `agno.tools` (NOT LangGraph).
- Accepts `user_id: str` first; asserts equality with session's user_id via `tool_hooks`.
- Attaches `tool_hooks=[cost_meter_hook, otel_hook, observe_hook, idempotency_hook]`.
- Returns a Pydantic model.
- On exception: hook writes outcome row `ok=false, error=...` and re-raises a typed error.

Tool list (one file per group):

1. `tools/search.py`
   - `search_web(user_id, query, max_results=10) -> list[SearchHit]` via Tavily.
   - `scrape_url(user_id, url) -> ScrapedPage` via Firecrawl.
2. `tools/zernio.py` (wraps adapter calls — resolves via provider registry under the hood)
   - `zernio_create_post`, `zernio_send_dm`, `zernio_comment`, `zernio_like`, `zernio_follow`,
     `zernio_get_post_analytics`, `zernio_get_account_analytics`, `zernio_inbox_list`.
   - Names retain `zernio_` prefix for continuity, but the adapter dispatches to the correct provider per ADR-006 (e.g., Instagram analytics actually hits Meta Graph, LinkedIn analytics actually hits the scraper).
3. `tools/memory.py`
   - `memory_read(user_id, goal, query, top_k=5) -> list[MemoryItem]`
   - `memory_write(user_id, goal, kind, content, metadata={}) -> MemoryItem`
4. `tools/approval.py`
   - `approval_enqueue(user_id, run_id, action_type, target, draft_content, draft_metadata) -> ApprovalRef`
   - Checks `profiles.auto_approve`; if true → status `auto_approved` + emits `rova/run.approved` Inngest event.
5. `tools/guardrails.py`
   - `guardrail_check(user_id, subject, text) -> GuardrailVerdict`
6. `tools/llm.py`
   - `llm_draft(user_id, prompt_id, variables, model='gemini-2.0-flash') -> LLMDraft`
   - Pulls active prompt from `prompt_versions`; auto-instrumented via `openlit` → Langfuse (research §8).

Also: `tools/__init__.py` exports `TOOLS = [...]` for consumption by Agno `Agent(tools=[...])`. `tools/common.py` holds the `tool_hooks` (`cost_meter_hook`, `otel_hook`, `observe_hook`, `idempotency_hook`) plus contextvars for `run_id`, `user_id`.

Do **not** use Agno's `requires_confirmation` HITL for user approval — our approval path is external via Inngest. Reserve `requires_confirmation` for programmatic policy gates if needed later.

## Out of scope
- Prompt bodies (brief 23).
- Memory internals (brief 26).
- Guardrail classifier internals (brief 28).
- Team / Agent definitions (briefs 24, 25).

## Files to create/modify
- NEW `rova-agent/src/rova_agent/tools/__init__.py`
- NEW `rova-agent/src/rova_agent/tools/search.py`
- NEW `rova-agent/src/rova_agent/tools/zernio.py`
- NEW `rova-agent/src/rova_agent/tools/memory.py`
- NEW `rova-agent/src/rova_agent/tools/approval.py`
- NEW `rova-agent/src/rova_agent/tools/guardrails.py`
- NEW `rova-agent/src/rova_agent/tools/llm.py`
- NEW `rova-agent/src/rova_agent/tools/common.py`
- NEW `rova-agent/tests/tools/test_search.py`
- NEW `rova-agent/tests/tools/test_llm.py`
- NEW `rova-agent/tests/tools/test_approval.py`
- NEW `rova-agent/tests/tools/test_hooks.py`

## Contract
- Every tool return value is a Pydantic model.
- All tools async-compatible; Agno calls via `await`.
- `user_id` mismatch with session's `user_id` raises `UserIdMismatch` and blocks execution.
- `agent_observations` row written in the same DB txn as external side-effects (`observe_hook`).

## Definition of done
- [ ] Each tool exercised by happy + one error-path unit test.
- [ ] OTel spans appear in Grafana; Langfuse shows `llm_draft` generations.
- [ ] `agent_observations` row created on every call (asserted).
- [ ] Auto-approve path emits Inngest event (mocked).
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/22-agent-tools/log.md`
