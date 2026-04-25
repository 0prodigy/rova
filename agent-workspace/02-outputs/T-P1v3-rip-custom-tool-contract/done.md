# Done Criteria — T-P1v3: Rip Custom Tool Contract

| Criterion | Status | Notes |
|---|---|---|
| `registry/base.py` deleted | PASS | git rm confirmed |
| `registry/runtime.py` deleted | PASS | git rm confirmed |
| `registry/langchain_adapter.py` deleted | PASS | git rm confirmed |
| `registry/__init__.py` deleted | PASS | git rm confirmed; directory empty and removed |
| `tools/dispatcher.py` deleted | PASS | git rm confirmed |
| `tools/protocol.py` deleted | PASS | git rm confirmed |
| `tests/tools/test_registry.py` deleted | PASS | git rm confirmed |
| B5 HITL tools subclass `BaseTool` | PASS | ask_user, record_outcome (user_id in schema), request_skill |
| B6 git tools subclass `BaseTool` | PASS | branch, commit, push, pr_create, pr_status |
| `tools/__init__.py` has static TOOLS list | PASS | 8 tools, get_tools() function |
| `routes/tools.py` uses get_tools() + DB sidecar | PASS | JOIN on tool_registry for metadata; disabled_at exclusion |
| `pytest tests/tools/ -v` passes | PASS | 50/50 tests green |
| Smoke: TOOLS prints 8 tool names | PASS | Output verified |
| ToolNode smoke runs without error | PASS | 8 tools, ToolNode constructed |
| `tool_registry` DB table preserved | PASS | Not touched; sidecar used in routes/tools.py |
| B5 Inngest event schema byte-identical | PASS | test_request_skill_inserts_row_and_emits_locked_event passes |
| Legacy tool exports preserved | PASS | try/except in tools/__init__.py for pre-pivot modules |
| `test_collection.py` added | PASS | 5 tests: isinstance check, count, names, get_tools(), create_react_agent |
| `scripts/smoke-react-agent.py` added | PASS | Runs clean; verifies ToolNode + create_react_agent |
| VERSIONS.md written | PASS | No new packages; existing pins used |
| progress.md written | PASS | Includes rationale, deviations, how-to-run |
| Contract deviations documented | PASS | action_id idempotency noted; user_id deviation resolved (added to schema) |
| `app/src/components/handoff/PostDetail.tsx` restored | PASS | Accidentally deleted in T-P1v3-B6; restored from M4 — npm build passes |
| Pre-existing failures not introduced by T-P1v3 | NOTED | test_health_endpoint fails due to M8-f INNGEST_SIGNING_KEY validation (pre-existing) |
