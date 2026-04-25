# Rova P1 Execution Plan v3 — Generic Engine + Self-Improving Loop

**Status:** Active
**Started:** 2026-04-25
**Author:** Sovereign orchestrator (main session)
**Supersedes:** `agent-workspace/01-briefs/P1-tickets.md` (archived)

## Architectural pivot

The earlier 18-ticket plan was bottom-up infrastructure (scrapers, browser-submit,
IMAP polling). User correction: **the engine should solve goals, not us**.

- **One generic backend.** Plan/act/observe/learn loop with a tool registry that grows.
- **Two product UIs** on top: career-mode, social-growth-mode. Same engine.
- **V1 acceptance bar:** copy-paste cards. Agent says "do this, paste result back."
  No scrapers, no auto-submit, no IMAP — those become tools the agent earns later.
- **Self-PR loop** is the killer feature: when the agent hits a missing capability,
  a coder sub-agent writes the tool, runs tests, opens a PR.

## Tool surface (pulled from OSS)

| Category | Implementation |
|----------|----------------|
| Shell    | `subprocess` in container, Envoy egress deny-all |
| Files    | stdlib (`pathlib`) |
| Web fetch + search | `httpx` + DuckDuckGo (no key) / Tavily (optional) |
| Browser  | Playwright Python (headless) |
| Git/GH   | PyGithub + `gh` CLI |
| Memory   | pgvector (migration 007 already wired) |
| Sub-agent | LangGraph subgraphs (Deep Agents pattern) |
| HITL     | LangGraph `interrupt()` + Inngest resume (already wired) |
| Schedule | Inngest (already wired) |

## Expert agents (LangGraph subgraphs, plan-and-execute)

1. **Planner** — produces DAG of subgoals from user goal
2. **Researcher** — web search + fetch + browse
3. **Executor** — invokes concrete tools (bash, file, http, browser)
4. **Observer** — parses results, decides success/fail
5. **Critic** — re-plans on failure
6. **HITL-Composer** — drafts copy-paste cards when blocked
7. **Learner** — promotes successful action sequences to skill library
8. **Coder** — writes new tools when gap detected, opens PR

## LLM fallback chain (per .env.local)

Primary: **Gemini Flash** (cheapest)
Fallback 1: **OpenAI GPT-4o**
Fallback 2: **Anthropic Sonnet**

Routed via LiteLLM proxy. `rova-plan` / `rova-exec` / `rova-classify` roles map
through the same chain with role-specific model preferences.

## Three test goals

1. **Career**: `Get me 10 qualified job leads + tailored cover letters as copy-paste cards`
2. **Social**: `Grow my LinkedIn audience: weekly content plan + draft posts as copy-paste cards`
3. **Personal**: `Plan a 2-week trip to Tokyo under $3,000 with day-by-day itinerary`

**Acceptance:** ≥ 2/3 reach a meaningful milestone via copy-paste path.

## Wave plan

### Wave A — Foundation (parallel)

| ID | Owner | Description |
|----|-------|-------------|
| A1 | rova-implementer | LiteLLM fallback chain Gemini→OpenAI→Anthropic, verified with synthetic 5xx |
| A2 | rova-implementer | Finalize `docker-compose-supabase-free.yml`, verify boots without Supabase, hosted Supabase via env |
| A3 | rova-implementer | DB migration: `tool_registry`, `skill_library`, `cross_user_skills`, `goal_runs_v2` (extends agent_runs) |
| A4 | rova-planner | Write `P1-tickets-v3.md` with detailed briefs for Waves B–G; archive old plan |

**Gate:** A1 verified; A2 boots clean; A3 applies; A4 reviewed by orchestrator.

### Wave B — Tool registry + standard tools (parallel after A)

| ID | Owner | Description |
|----|-------|-------------|
| B1 | rova-implementer | Tool registry runtime: load/list/invoke; hot-reload on registry changes |
| B2 | rova-implementer | Tools: `bash_exec` (sandboxed), `file_read`, `file_write`, `file_edit` |
| B3 | rova-implementer | Tools: `web_search` (DDG), `web_fetch` (httpx), `web_browse` (Playwright) |
| B4 | rova-implementer | Tools: `memory_search`, `memory_write`, `skill_recall` |
| B5 | rova-implementer | Tools: `ask_user` (HITL), `record_outcome`, `request_skill` |
| B6 | rova-implementer | Tools: `git_branch`, `git_commit`, `gh_pr_create` (limited scope) |
| B7 | rova-security | Review B2–B6 for sandbox escape, RLS, secret leak |

**Gate:** Each tool has unit test + can be invoked from a smoke LangGraph node.

### Wave C — Expert agents wired (sequential within wave)

| ID | Owner | Description |
|----|-------|-------------|
| C1 | rova-implementer | LangGraph state graph: planner → executor → observer → loop |
| C2 | rova-implementer | Planner subgraph (plan-and-execute pattern) |
| C3 | rova-implementer | Researcher subgraph (uses B3 tools) |
| C4 | rova-implementer | Executor subgraph (tool invocation + retry policy) |
| C5 | rova-implementer | Observer + Critic — outcome parsing + replan trigger |
| C6 | rova-implementer | HITL-Composer — copy-paste card builder |
| C7 | rova-implementer | Learner — pattern extraction → skill_library |

**Gate:** Smoke goal end-to-end via API; HITL card returned; outcome recorded.

### Wave D — Self-PR loop

| ID | Owner | Description |
|----|-------|-------------|
| D1 | rova-implementer | `request_skill` event → coder sub-agent (Claude Agent SDK or LangGraph) |
| D2 | rova-implementer | Coder writes Python tool + pytest, runs locally in sandbox |
| D3 | rova-implementer | Branch + commit + `gh pr create` with structured body |
| D4 | rova-implementer | Hot-reload tool registry on PR merge (or manual trigger for now) |
| D5 | rova-security | Review D1–D4 — token scope, branch protection, sandbox |

**Gate:** Trigger a synthetic skill request; PR opens with valid Python + passing test.

### Wave E — Backend E2E

| ID | Owner | Description |
|----|-------|-------------|
| E1 | rova-implementer | Fire goal 1 (career) via API; capture trace |
| E2 | rova-implementer | Fire goal 2 (social) via API; capture trace |
| E3 | rova-implementer | Fire goal 3 (Tokyo) via API; capture trace |
| E4 | rova-implementer | Fix gaps surfaced; ≥ 2/3 reach milestone |

**Gate:** 2/3 goals produce coherent copy-paste cards. Self-PR fires ≥ once.

### Wave F — Frontend rebuild

| ID | Owner | Description |
|----|-------|-------------|
| F1 | rova-implementer | Strip pre-pivot legacy routes (analytics, compose, posts, queue, outreach) |
| F2 | rova-implementer | Goal intake — career mode |
| F3 | rova-implementer | Goal intake — social-growth mode |
| F4 | rova-implementer | Plan view (DAG visualization) |
| F5 | rova-implementer | HITL queue + copy-paste action cards |
| F6 | rova-implementer | Run detail page (steps, observations, outcomes) |
| F7 | rova-implementer | Skill library + tool registry browser |

**Gate:** All routes render; auth via Supabase; backend wired; no legacy routes.

### Wave G — Final E2E + merge

| ID | Owner | Description |
|----|-------|-------------|
| G1 | rova-implementer | Run all 3 goals through UI |
| G2 | rova-implementer | Smoke flow with `docker-compose-supabase-free.yml` |
| G3 | rova-security | Final security pass |
| G4 | orchestrator | Merge to main |

**Gate:** ≥ 2/3 UI-driven goals reach milestone; security clean; main updated.

## Docker build/run cadence

After each wave: `./scripts/dev-up.sh` rebuilds + boots; `./scripts/run-user-flow.sh`
runs smoke. On failure, dispatch a fix subagent before advancing.

## Subagent model selection

| Agent | Model | Use |
|-------|-------|-----|
| rova-planner | Opus | Specs, tickets, ADRs |
| rova-implementer | Sonnet | All implementation |
| rova-security | Opus | Review, audit |
| rova-haiku-scout | Haiku | Research lookups |

## Progress log

See `agent-workspace/PROGRESS.md` (append-only).
