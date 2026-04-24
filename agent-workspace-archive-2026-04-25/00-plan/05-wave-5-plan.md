# Wave 5 plan — "close the can-a-customer-buy-this? gap"

Wave 5 is a corrective wave. Waves 1-4 shipped a build that passes CI but the CEO rejected: no end-to-end goal run, static goal form, no way for the agent to ask the user questions, no media generation, legacy SocialClaw landing. Wave 5 closes those five gaps.

## Tickets (full briefs in `agent-workspace/01-briefs/wave-5/`)

| ID        | Title                                    | Complexity | Owner type     | Notes |
|-----------|------------------------------------------|------------|----------------|-------|
| T-W5-R1   | Media vendor research (Haiku)            | S          | research-agent | Blocks 03a/b |
| T-W5-01   | Conversational goal wizard               | M          | fullstack      | Replaces static form + static quiz endpoint |
| T-W5-02   | Action Center (HITL questions)           | M          | fullstack + python | Mirror of approval_queue pattern |
| T-W5-03a  | Image + GIF generation on-demand         | M          | fullstack      | fal.ai, compose UI |
| T-W5-03b  | Video + agent auto-invoke content node   | M          | fullstack + python | Extends 03a; LLM prompt change, not code branch |
| T-W5-04   | Landing page Rova revamp                 | M          | frontend       | Kills SocialClaw copy; LCP <2.5s |
| T-W5-05   | E2E validation runbook                   | S          | test-engineer  | Executable checklist; SQL-backed |

## Dependency DAG

```
T-W5-R1
   │
   ├─► T-W5-03a ──► T-W5-03b ──┐
   │                            ├─► T-W5-05
T-W5-01  ──────────────────────┤
T-W5-02  ──────────────────────┤
T-W5-04  ──────────────────────┘
```

Soft contract across tickets: `quiz_answers.needs_visuals: "none"|"image"|"gif"|"video"|"mixed"`. T-W5-01 produces it; T-W5-03b consumes it.

## Parallelization (2-3 day target)

**Day 1:** Haiku research (4h) → unblocks 03a. In parallel: implementers start 01, 02, 04.
**Day 2:** 03a starts. 01/02/04 complete UI + E2E.
**Day 3:** 03b lands. 05 runbook written + Goal A dry-run by orchestrator.

## Migration numbering

`020_agent_questions.sql` (T-W5-02), `021_media_assets.sql` (T-W5-03a). Other tickets: no migration.

## Decisions

- ADR-011 (`agent-workspace/04-decisions/ADR-011-media-generation-stack.md`): fal.ai single vendor default, pending T-W5-R1 confirmation.
- No new paid vendor beyond fal.ai in this wave.
- Conversational wizard system prompt is versioned at `rova-agent/src/rova_agent/prompts/wizard/conversational_clarifier.md`.
- Action Center is a **separate** table/event namespace from approval_queue — do not conflate.

## Feature completeness enforcement

Every ticket brief has an explicit **E2E test path** section and a **no dead buttons** clause. Definition of done includes:
- Playwright or pytest green.
- `02-outputs/T-W5-<id>/log.md` written.
- For UI tickets: screenshots attached to the log.

## Exit criteria

All seven tickets Done + T-W5-05 runbook successfully walks Goal A end-to-end by the orchestrator. If Goal B/C surface gaps, those become Wave 6 tickets — acceptable.

## Related

- `PRINCIPLES.md` §3 (feature completeness) + §4 (OSS inspiration).
- `agent-workspace/PROGRESS.md` (tracks Wave 1-4; update this wave separately in `02-outputs/` logs).
- `agent-workspace/01-briefs/wave-5/README.md` — long-form wave overview.
