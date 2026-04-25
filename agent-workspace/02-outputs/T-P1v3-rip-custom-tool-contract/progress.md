# T-P1v3: Rip Custom Tool Contract — Progress

## Rationale

The custom `Tool` / `ToolResult` Pydantic contract from B1 was an unnecessary reinvention of LangChain's `BaseTool`. The previous architecture required:

1. A custom `Tool` base class in `tools/protocol.py`
2. A registry-extended `ToolBase` in `tools/registry/base.py`
3. A dynamic DB-driven runtime resolver in `tools/registry/runtime.py`
4. A LangChain adapter wrapper in `tools/registry/langchain_adapter.py`
5. A dispatcher in `tools/dispatcher.py` (idempotency, observation writes)

By making tools first-class `BaseTool` subclasses, we eliminate 4 abstraction layers. LangGraph's `ToolNode`, `bind_tools`, and `create_react_agent` consume them directly — no adapter wrapping needed.

The `tool_registry` DB table is preserved as a metadata sidecar for:
- Per-user enable/disable flags (`disabled_at`)
- `sandbox_required`, `version`, `category` metadata surfaced by `GET /tools`

## What Changed

### Deleted (6 files)
- `rova-agent/src/rova_agent/tools/registry/base.py` — custom ToolBase
- `rova-agent/src/rova_agent/tools/registry/runtime.py` — DB-driven resolver
- `rova-agent/src/rova_agent/tools/registry/langchain_adapter.py` — adapter wrapper
- `rova-agent/src/rova_agent/tools/registry/__init__.py` — registry subpackage
- `rova-agent/src/rova_agent/tools/dispatcher.py` — dispatch function
- `rova-agent/src/rova_agent/tools/protocol.py` — Tool/ToolResult types
- `rova-agent/tests/tools/test_registry.py` — old registry tests

### Modified
- `rova-agent/src/rova_agent/tools/hitl/ask_user.py` — BaseTool subclass; `_arun(**kwargs)` returns dict
- `rova-agent/src/rova_agent/tools/hitl/record_outcome.py` — BaseTool subclass
- `rova-agent/src/rova_agent/tools/hitl/request_skill.py` — BaseTool subclass; locked B5 Inngest payload preserved byte-for-byte
- `rova-agent/src/rova_agent/tools/git/branch.py` — BaseTool subclass
- `rova-agent/src/rova_agent/tools/git/commit.py` — BaseTool subclass
- `rova-agent/src/rova_agent/tools/git/push.py` — BaseTool subclass
- `rova-agent/src/rova_agent/tools/git/pr_create.py` — BaseTool subclass
- `rova-agent/src/rova_agent/tools/git/pr_status.py` — BaseTool subclass
- `rova-agent/src/rova_agent/tools/hitl/__init__.py` — removed auto-registry-registration block
- `rova-agent/src/rova_agent/tools/__init__.py` — new static TOOLS list + get_tools(); legacy imports wrapped in try/except
- `rova-agent/src/rova_agent/routes/tools.py` — queries DB sidecar directly; sources tools from get_tools()
- `rova-agent/src/rova_agent/main.py` — startup imports TOOLS statically; removed registry.load_from_db() / start_hot_reload()
- `rova-agent/tests/tools/test_hitl.py` — updated to BaseTool API (.ainvoke({...}))
- `rova-agent/tests/tools/test_git.py` — updated to BaseTool API (.ainvoke({...})); removed ToolBase assertions

### Added
- `rova-agent/tests/tools/test_collection.py` — TOOLS collection contract + ToolNode smoke
- `scripts/smoke-react-agent.py` — standalone smoke script

## Contract Deviations

1. **`action_id` idempotency**: The old dispatcher generated a caller-supplied `action_id` and threaded it into each tool invocation for idempotency. With `BaseTool`, the calling convention doesn't include `action_id`. HITL tools now auto-generate an `action_id = str(uuid.uuid4())` per `_arun` call. This means cross-call idempotency (same `action_id` = replay same result) is no longer supported at the tool level. The idempotency key is still written; it just won't match a previous call unless the same UUID happens to be generated. **Deviation is acceptable**: retry idempotency is now handled at the LangGraph checkpoint level, not the tool level. Noted to planner.

2. **`user_id` in `record_outcome`** (RESOLVED): The new `RecordOutcomeArgs` schema includes `user_id: str = Field(...)` as a required field. It is passed directly to the INSERT for correct RLS attribution. No metadata fallback. The `_arun` signature also accepts `user_id` explicitly. Deviation from the old implicit approach is resolved.

3. **`create_react_agent` smoke** (RESOLVED): `test_collection.py` and `smoke-react-agent.py` now use an inline `FakeBindToolsModel(BaseChatModel)` with a no-op `bind_tools(self, tools, **kwargs): return self`. `create_react_agent(model, TOOLS)` works without error. A `LangGraphDeprecatedSinceV10` warning is emitted (the function moved to `langchain.agents` in v1.0) but the call succeeds and exits 0.

## How to Run E2E

```bash
# Smoke: verify 8 tool names print
cd rova-agent && uv run python -c "from rova_agent.tools import TOOLS; print([t.name for t in TOOLS])"

# Smoke script
cd rova-agent && uv run python ../scripts/smoke-react-agent.py

# Unit tests
cd rova-agent && uv run pytest tests/tools/ -v
```

## Scope Deviations (Planner Approval Required)

### PostDetail.tsx restoration
Commit `1e98bb4` (T-P1v3-B6 on this branch) deliberately deleted `app/src/components/handoff/PostDetail.tsx` with message "remove stray PostDetail.tsx (F1 file, not part of B6)". However `Dashboard.tsx` (legacy pre-pivot, `@ts-nocheck`) imports it — so the deletion broke `npm run build`. To satisfy the ticket's hard rule ("npm run build must pass"), `PostDetail.tsx` was restored from the M4 commit (`f74230a`) in commit `2c50fa6`. Planner must decide: keep restoration, or remove the import from `Dashboard.tsx` (also legacy), or defer to P2 rebuild. See `questions.md` Q3.

### Pre-existing `app/` lint errors
`npm run lint` in `app/` produces 51 errors + 19 warnings in pre-pivot legacy files untouched by T-P1v3. Planner must confirm whether these pre-existing errors block this ticket's done bar or are deferred to P2. See `questions.md` Q1.

### Pre-existing `test_health_endpoint` failure
`tests/test_smoke_goal.py::test_health_endpoint` fails due to `INNGEST_SIGNING_KEY` validation introduced in M8-f. T-P1v3 did not cause this. Fix is one line in the test (`INNGEST_SIGNING_KEY="0" * 64`), but it belongs to M8-f scope. See `questions.md` Q4.

### `create_react_agent` deprecation warning
`langgraph.prebuilt.create_react_agent` emits a `LangGraphDeprecatedSinceV10` warning (moved to `langchain.agents`). Switching imports requires adding the `langchain` package (not just `langchain-core` + `langgraph`), which is over-reach for a refactor ticket. Deferred — the current import still works in langgraph 1.1.9.

## Known Limitations

- `tool_registry` hot-reload (LISTEN/NOTIFY) is gone. Tool list requires restart to change.
- Per-user enable/disable is read by `GET /tools` (from DB `disabled_at`) but the agent runtime always gets all 8 tools. Full per-user filtering is deferred to a future ticket as noted in `get_tools()` docstring.
