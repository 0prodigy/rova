# T-P1v3: Planner Questions — Blocking Done Declaration

## Q1: Do pre-existing `app/` lint errors block this ticket's done declaration?

**Context:** `npm run lint` in `app/` emits 51 errors + 19 warnings (70 total). These are all in pre-pivot legacy code that predates T-P1v3 entirely — verified by checking git log; they existed at commit `f74230a` (T-P0 M4). None of the files with lint errors were touched by T-P1v3.

The ticket's hard rule says: "Do not declare done until `npm run build` + `npm run lint` pass."

**Options:**
- A. Accept: pre-existing `app/` lint errors don't block T-P1v3's done declaration, since T-P1v3 only touches `rova-agent/` (the Python side). The `app/` lint errors are slated for the P2 UI rebuild per `CLAUDE.md`. Record as a known limitation.
- B. Fix: fix the 51 `app/` lint errors as part of this ticket (significant scope creep; likely not intended).

**Recommendation:** Option A. T-P1v3 is a pure Python/tool-contract ticket. The lint errors are in `/* eslint-disable */ // @ts-nocheck` pre-pivot components that CLAUDE.md says are pending P2 rebuild.

---

## Q2: Can `scripts/run-user-flow.sh` be waived for this ticket?

**Context:** `run-user-flow.sh` requires: running Supabase-local stack (port 54321-54322), Docker daemon, and `.env.local` with `ANTHROPIC_API_KEY`. It exercises the full stack E2E including `POST /goal`, which depends on a running LangGraph agent with a live LLM proxy.

T-P1v3 does not change the agent graph, routes, or any service-boundary code. It only deletes abstraction layers inside `tools/` and refactors tools to `BaseTool`. The existing `pytest tests/tools/` (50/50 passing) covers all modified code paths with real mocked side-effects.

**Options:**
- A. Waive: `run-user-flow.sh` is a stack-integration test and is not feasible without a live stack. The ticket-level E2E is `pytest tests/tools/` + `smoke-react-agent.py` — both pass. Accept this as the done bar for a pure refactor ticket.
- B. Run: planner provides the stack (Supabase + Docker + LLM key) and the implementer runs `run-user-flow.sh`.

**Recommendation:** Option A for this refactor. No service boundaries changed.

---

## Q3: `PostDetail.tsx` scope deviation — keep or revert?

**Context:** Commit `1e98bb4` (T-P1v3-B6, on this branch) deliberately deleted `app/src/components/handoff/PostDetail.tsx` with message "remove stray PostDetail.tsx (F1 file, not part of B6)". However `Dashboard.tsx` (legacy pre-pivot) imports it — so the deletion broke `npm run build`.

To make `npm run build` pass (required by ticket hard rules), `PostDetail.tsx` was restored from the M4 commit (`f74230a`) — the last known-good version before B6 accidentally modified it.

**Options:**
- A. Keep restoration: restore `PostDetail.tsx` (done in commit `2c50fa6`). The pre-pivot Dashboard still works; npm build passes.
- B. Remove the Dashboard import instead: remove the `import { PostDetail } from "./PostDetail"` from `Dashboard.tsx` (the entire Dashboard component is pre-pivot legacy, `@ts-nocheck`). This is a small surgery but still `app/` scope.
- C. Planner takes this decision: since both `Dashboard.tsx` and `PostDetail.tsx` are pre-pivot legacy targeted for P2 rebuild, this is a P2 concern. Keep restoration for now (status quo) and mark for P2.

**Recommendation:** Option C / keep restoration. The file was originally part of the codebase (M4 committed it). The B6 deletion was unintentional. Restoration to M4 state is the minimal intervention.

---

## Q4: `test_health_endpoint` pre-existing failure — who owns the fix?

**Context:** `tests/test_smoke_goal.py::test_health_endpoint` fails with:
```
INNGEST_SIGNING_KEY: Value error, must be a 64-character hex string
```
This failure was introduced in M8-f (Inngest signing key ticket), not by T-P1v3. Verified by testing the pre-T-P1v3 state at commit `69e1333`.

The test patches `_build_inngest_client` but `Settings()` validation runs before the patch takes effect, so `INNGEST_SIGNING_KEY=test-inngest-signing-key` fails the 64-hex-char validator.

**Fix options:**
- A. In the test: add `INNGEST_SIGNING_KEY="0" * 64` to the env overrides (one line in the test).
- B. In settings.py: make the validator conditional on `INNGEST_DEV_MODE` env var.
- C. Assign to M8-f author for a hotfix commit.

**Recommendation:** Option A — it's one line and unambiguous. But since it belongs to M8-f scope, I'm flagging to planner rather than fixing it here.
