# T-CODER-AGENT-01 — LLM-args bypass full graph orchestration

**Status:** open
**Filed by:** dogfooding the live E2E (run 08f293b4-...) on 2026-04-25
**Priority:** P1
**Wave dependency:** none

## Symptom

Driving a real career goal end-to-end (resume PDF → planner → researcher →
executor → observer → critic → hitl_composer → cards) succeeds in pieces but
the **full chain never produces a card**. Run finishes with
`status="awaiting_user", wait_reason="replan_confirm", cards=0` even after
5–7 plan nodes are generated. Direct invocation of `HITLComposer.run(state)`
DOES produce a real tailored card (proven on run `08f293b4-...`); the
orchestration layer is what's broken.

## Root cause

The Researcher uses `langgraph.prebuilt.create_react_agent(model, TOOLS)`.
Inside that ReAct loop the LLM emits tool calls whose arg dicts include
hallucinated literal-string values for `user_id` / `run_id` (e.g.,
`{"user_id": "user_id", "run_id": "run_id"}`). Multiple tools then explode:

- `memory_write._arun` → `asyncpg DataError: invalid UUID 'user_id'`
- `ask_user._arun` → same
- `request_skill._arun` → same (not yet hit, but same pattern)

In this session we patched `memory_write` and `ask_user` to detect the
hallucination and return a structured-error string instead of raising —
silences the spam, but the executor LLM still wastes ticks on these calls.
After ~2 ticks of failures the observer escalates to critic, which sets
`wait_reason=replan_confirm` and the run halts.

The executor agent (`agents/executor.py`) was patched to **inject** state's
`run_id`/`user_id` over whatever the LLM produced — but only for tools picked
by the executor, **not** for tools picked by the Researcher's ReAct loop.

## Fix sketch

Two complementary fixes:

1. **Researcher**: replace `langgraph.prebuilt.create_react_agent` with a
   custom ReAct loop that, before each tool call, overwrites
   `tool_call.args["user_id"]` and `["run_id"]` with the agent state values
   (mirrors `agents/executor.py`'s injection block). Keep the LLM's
   freedom over all other args.

2. **Tools**: every BaseTool that needs identity should NOT expose
   `user_id` / `run_id` in its `args_schema` at all. Move them out of
   args_schema and onto a runtime context object (e.g., a contextvar set
   per tick by the dispatcher). This removes the LLM's ability to
   hallucinate them.

Option (2) is the structural fix; (1) is the quick-win.

## Acceptance

- [ ] `make goal RESUME=...` ends with `status="awaiting_user",
  wait_reason="approval", cards >= 1` (NOT `replan_confirm`).
- [ ] Card body is a tailored cover letter referencing real resume content.
- [ ] No `*.invalid_user_id` warnings during the run.
- [ ] Existing 273 tests still pass.

## Reproducer

```
make goal RESUME=/Users/prodigy/Downloads/test_candidate_resume.pdf
```
Watch `wait_reason` end as `replan_confirm` (bug) vs `approval` (fixed).

## Workaround in place

`scripts/fire_career_goal.py` currently directly invokes `HITLComposer().run(state)`
after `_drive_real_graph` returns. This proves the card pipeline works and
gives a demo path. Remove the workaround once T-CODER-AGENT-01 lands.
