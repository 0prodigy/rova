# Rova — Agent Workspace (pivot era, starts 2026-04-25)

**This is the live workspace.** Anything in `agent-workspace-archive-2026-04-25/` is superseded social-app-era work and must not be treated as current. If you are an agent: do not read the archive unless a brief explicitly references a file in it.

## Read this in order

1. `../PRINCIPLES.md` — binding rules (no stubs, OSS-first, feature-complete).
2. `00-plan/00-mission.md` — locked product + tech decisions carried forward (still source of truth for items it covers).
3. `00-plan/10-architecture-v2.md` — **skeleton** pivot architecture. `TBD → see ADR-NNN` pointers mark open decisions. Do not treat it as signed until all referenced ADRs are signed.
4. `04-decisions/02[0-9]-*.md` + `030-*.md` — 11 open ADR stubs (020–030) driving the pivot.
5. `05-research/*.md` — 9 pivot-era research reports cited by the ADRs.

## Directory contract

| Dir | Purpose |
|-----|---------|
| `00-plan/` | Mission brief, architecture doc, wave plans |
| `01-briefs/` | One brief per implementer ticket (currently empty — briefs arrive once ADRs land) |
| `02-outputs/<ticket-id>/` | Implementer progress, E2E logs, deviations |
| `03-context/` | PRD, design handoff, user directives |
| `04-decisions/` | ADRs (020+ are pivot-era; pre-pivot ADRs 000–011 live in archive) |
| `05-research/` | Sourced research reports cited by ADRs |

## Status (2026-04-25)

- Sub-agents registered: `rova-planner`, `rova-haiku-scout`, `rova-implementer`, `rova-security` (see `.claude/agents/`).
- Architecture v2 = skeleton; ADRs 020–030 = stubs.
- No implementation work started under the pivot yet — blocked on ADRs 020, 024, 029, 030 signing.

## Invariants (do not violate)

1. **Core-path invariant.** Core boots with an LLM key + OSS self-host only. Every paid vendor is an opt-in upgrade behind a capability flag.
2. **OSS-first.** If the problem is solved upstream, copy-adapt-credit. If a pkg is unusable, copy its core classes with attribution. Never reinvent.
3. **Feature-complete or "Coming soon".** No stubs in shipped paths.
4. **Deploy per phase.** Every wave ships `scripts/build.sh` + `scripts/run-user-flow.sh`. A wave is not done without both green.
