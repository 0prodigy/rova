# Wave 5 — Close the "can a customer actually buy this?" gap

## Why this wave exists

Waves 1-4 shipped a build that passes CI but the CEO rejected. Nobody has driven a goal loop end-to-end. The goal wizard is a static form. The agent has no way to ask the user clarifying questions mid-run. There is no media generation. The landing page still sells SocialClaw, not Rova.

This wave fixes the five specific gaps that block a customer running a goal to completion.

## Tickets

| ID        | Title                                    | Complexity | Agent type     | Blocks   |
|-----------|------------------------------------------|------------|----------------|----------|
| T-W5-R1   | Media vendor research (Haiku)            | S          | research-agent | 03a, 03b |
| T-W5-01   | Conversational goal wizard               | M          | frontend-ui + backend-dev | 05 |
| T-W5-02   | Action Center (HITL question queue)      | M          | db-architect + backend-dev + python-agent-dev + frontend-ui | 05 |
| T-W5-03a  | Image + GIF generation (on-demand)       | M          | backend-dev + frontend-ui | 03b, 05 |
| T-W5-03b  | Video gen + agent auto-invoke content node | M        | python-agent-dev + backend-dev | 05 |
| T-W5-04   | Landing page Rova revamp                 | M          | frontend-ui    | 05       |
| T-W5-05   | E2E validation runbook                   | S          | test-engineer  | —        |

## Dependency DAG

```
T-W5-R1 (research)
    │
    ├─► T-W5-03a (image/gif) ──► T-W5-03b (video + agent) ──┐
    │                                                         ├─► T-W5-05 (runbook)
T-W5-01 (wizard) ─────────────────────────────────────────────┤
T-W5-02 (action center) ──────────────────────────────────────┤
T-W5-04 (landing) ────────────────────────────────────────────┘
```

### Soft contracts between tickets

- **T-W5-01 → T-W5-03b:** Wizard emits optional quiz answer `needs_visuals: "image"|"gif"|"video"|"mixed"|"none"` into `agent_runs.state.params.quiz_answers.needs_visuals`. T-W5-03b's agent content node reads this exact key to decide auto-invocation. Both briefs name the key explicitly.
- **T-W5-02 → T-W5-01:** Wizard itself is synchronous LLM chat, not the agent. It does NOT use the Action Center — those are two different HITL channels. Document in both briefs to prevent confusion.
- **T-W5-03a → T-W5-03b:** 03a defines the `media_assets` table + `generateImage` / `generateGif` library functions; 03b reuses those plus adds `generateVideo` and the agent node.

## Parallelization plan (2-3 day budget)

**Day 1 (parallel):**
- T-W5-R1 runs first (4 hours Haiku) — blocks 03a and 03b.
- T-W5-01 wizard backend + UI (1 Sonnet implementer, full day).
- T-W5-02 migration + API routes + Python tool (1 Sonnet implementer, full day).
- T-W5-04 landing page revamp (1 Sonnet implementer, full day).

**Day 2 (parallel):**
- T-W5-02 UI + E2E test (same implementer finishes).
- T-W5-03a image+gif backend + compose UI (1 Sonnet implementer, full day). Starts once T-W5-R1 completes.
- T-W5-01 final polish + E2E.
- T-W5-04 final polish + E2E.

**Day 3:**
- T-W5-03b video + agent auto-invoke (1 Sonnet implementer, full day).
- T-W5-05 runbook writing + scripted smoke (test-engineer implementer, parallel).
- Orchestrator runs the runbook against the full stack; gaps go back to owner tickets.

## Migration numbering

Next free number is **020**. T-W5-02 uses **020**. T-W5-03a uses **021**. T-W5-03b uses **022** (only if video needs a storage-metadata column; otherwise it extends the table 021 created).

T-W5-01 needs **no new migration** — `goals` table and `agent_runs.state` jsonb already exist; `profiles.brand_voice` already exists per CLAUDE.md.

T-W5-04 needs no new migration.

## OSS inspiration for the wave (per PRINCIPLES.md §4)

- **T-W5-01:** `langchain-ai/social-media-agent` clarification-loop pattern, `vercel/platforms` onboarding UX polish. Do NOT rebuild from scratch — copy the ReAct-style clarifier prompt and the multi-turn state machine.
- **T-W5-02:** Mirror the existing `approval_queue` pattern in `008_approval_queue.sql` and `rova-agent/src/rova_agent/tools/queue.py`. Same table shape, same Inngest pause pattern, different event namespace. Do NOT invent a new pattern.
- **T-W5-03a/b:** Reuse fal.ai's `@fal-ai/client` npm package (TS side) and `fal-client` PyPI (Python side). No wrapper abstractions — call their SDK directly per the Langfuse observability wrapping already in place.
- **T-W5-04:** Linear, Cursor, Rewind landing pages. Use Framer Motion (already installed) for animated demo.
- **T-W5-05:** Not code — runbook.

## Non-negotiables (PRINCIPLES.md)

- **Feature completeness:** every ticket ships with real DB writes, real external calls, one green E2E test. No stubs. No "coming soon" in the tickets' scope — only on out-of-scope items explicitly listed.
- **No dead buttons:** every UI element added must either work or be visibly disabled with a tooltip.
- **One E2E test per feature.** Playwright for UI, pytest for Python agent paths.
- **Tracing:** every LLM/media call logs to `usage_events`; every agent run path still emits Langfuse traces.
- **No new paid vendor without ADR:** fal.ai is new and requires `ADR-011-media-generation-stack.md` (in `04-decisions/`). Any alternative to fal.ai requires citing T-W5-R1 research.

## Exit criteria for the wave

All five tickets Done + T-W5-05's runbook executes clean for at least Goal A (Grow IG Followers) end-to-end with the orchestrator. Remaining two goals (LinkedIn interview / IG collab) may surface gaps that spawn Wave 6 tickets — that is acceptable.

## File locations

- Briefs: `agent-workspace/01-briefs/wave-5/T-W5-0*.md`
- Research: `agent-workspace/05-research/media-gen-freemium-2026.md` (to be written by T-W5-R1)
- ADR: `agent-workspace/04-decisions/ADR-011-media-generation-stack.md`
- Runbook: `agent-workspace/06-validation/e2e-runbook.md`
- Implementer progress: `agent-workspace/02-outputs/T-W5-<id>/log.md`
