# Wave 1 handoff — for the next agent picking up fresh

**Written:** 2026-04-25, during T-P0 execution.
**Audience:** any agent (planner, implementer, or scout) starting a fresh session after Wave 1 (T-P0) lands. Read this first. It replaces the need to re-read the whole pivot history.

---

## TL;DR (60-second brief)

Rova pivoted from a social-posting tool to a **generic goal-completion agent platform** on 2026-04-25. Goalrunner is the first product. "Get me 10 interview calls" is the reference goal.

12 ADRs signed (020–031). 1 architecture doc, 1 protocols doc, 1 UI-direction doc, 1 playbook (Supabase migrations), 1 implementer brief (T-P0 core stack skeleton). Pre-pivot `agent-workspace/` was archived in full to `agent-workspace-archive-2026-04-25/` — **do not read the archive unless a brief names a specific file**.

Core path = LLM key + OSS self-host only. Platforms are **accelerators, not prerequisites**. Every outbound action has a copy-content fallback. Paid vendors are all opt-in.

T-P0 (Wave 1) is the runnable foundation: docker-compose + migrations + Agno→LangGraph swap + Zernio rip + smoke-goal E2E + reusable build/run scripts. No product features.

---

## Reading order for a fresh session

| # | Path | Why |
|---|------|-----|
| 1 | `PRINCIPLES.md` (repo root) | Binding rules — no stubs, OSS-first, feature-complete. |
| 2 | `agent-workspace/00-plan/20-protocols.md` | Operating protocols — retry budget, stuck handling, git, versions. |
| 3 | `agent-workspace/00-plan/10-architecture-v2.md` | Live architecture. ADR status table, subsystems, invariants. |
| 4 | `agent-workspace/04-decisions/031-capability-doctrine.md` | Most consequential doctrine. Platforms are accelerators. |
| 5 | `agent-workspace/00-plan/30-ui-design-direction.md` | Linear × Bloomberg aesthetic for P2. |
| 6 | `agent-workspace/01-briefs/tickets.md` | Board of tickets. |
| 7 | `agent-workspace/02-outputs/T-P0/progress.md` | What Wave 1 actually shipped (populated by the T-P0 implementer). |
| 8 | `agent-workspace/06-playbooks/` | Institutional memory — check before every ops task. |

**Do not read** unless a brief sends you there:
- `agent-workspace-archive-2026-04-25/**` — pre-pivot, superseded.
- `app/src/app/dashboard/**` — UI being replaced in P2; don't invest effort in polishing it.
- `rova-agent/src/rova_agent/**` if it pre-dates T-P0 — T-P0 rewrote it on top of LangGraph; anything Agno-era is gone.

---

## Locked architecture — compressed

### Invariants (any PR that breaks one is blocked)
1. **Core-path invariant.** Fresh clone + LLM key → `./scripts/run-user-flow.sh` green. No paid vendor required.
2. **Capability doctrine (ADR-031).** `required` blocks intake; `accelerator` suggests never blocks; every action has a `copy_payload`.
3. **Feature-complete or "Coming soon"** (`PRINCIPLES.md §3`). No stubs in shipped paths.
4. **Deploy per phase (ADR-030).** Every wave ships `scripts/build.sh` + `scripts/run-user-flow.sh` green.

### Tech stack (final)
| Concern | Decision | ADR |
|---------|----------|-----|
| Agent engine | LangGraph 1.x + deepagents 0.5.3 (pinned) on Postgres checkpointer | 020 |
| Sandbox | DockerSandbox core, Envoy egress-proxy; E2B/Modal opt-in | 022 |
| Browser | self-host Playwright + browser-use; Browserbase opt-in | 023 |
| LLM gateway | LiteLLM self-host, role-routed (`rova-plan/exec/classify`), pre-flight USD cap | 024 |
| Billing | v1 flat sub + daily USD cap; BYOK/PAYG in v1.1 | 025 |
| Memory | pgvector IVFFlat + metadata pre-filter + Karpathy wiki in Storage | 026 |
| Skills | Anthropic SKILL.md + 4-status lifecycle + concordance promotion | 027 |
| Observability | Langfuse self-host + OTel + 6-col `agent_runs` + Supabase Realtime | 028 |
| Image/video | in-house `MediaProvider` interface; fal/Runway BYOK + ComfyUI local | 029 |
| Social adapters | oneshot Zernio rip; LinkedIn via browser-use core, Unipile opt-in; goal-first sequencing | 021 |
| UI | Linear × Bloomberg; DESIGN.md + shadcn/ui + TanStack Table + Tremor + Ladle | 30-ui doc + [design scout](../05-research/design-md-and-ui-stack-2026-04.md) |

### Rejected / opt-in (not on core path)
Zernio (ripped), Agno (swapped for LangGraph), hosted Langfuse, Modal, E2B, Browserbase, Unipile, OpenRouter, hosted Stripe-only billing. All accessible behind capability flags or via user-supplied keys; none required.

---

## Wave status

| Wave | Scope | Status |
|------|-------|--------|
| **P0 / T-P0** | Capability-free core stack skeleton | In flight at time of handoff. See `02-outputs/T-P0/progress.md` for milestone state. |
| **P1** | Capability-free reference goal ("get me N interview calls"): job-portal scrape + browser-apply + resume-tailoring + copy-content outreach + KPI tracking | Blocked on T-P0 green |
| **P2** | Operator UI rebuild (Linear × Bloomberg) | Scout report already in `05-research/design-md-and-ui-stack-2026-04.md` — brief ready to author after T-P0 |
| **P3** | Memory & learning (user + shared) + wiki compaction | Blocked on P1 |
| **P4** | Billing live (Razorpay) + daily USD cap | Blocked on T-P0 |
| **P5** | Platform adapter tiles in parallel: Bluesky direct / Meta Graph / LinkedIn via browser-use / Twitter | Blocked on P1 |
| **P6** | BYOK + PAYG + margin + compute tiers UI | Blocked on P4 |

---

## Active agents at handoff time

Check `git log --oneline main -10` and `git log --oneline feat/T-P0-skeleton` to see what T-P0 landed before handoff.

- `rova-implementer` was spawned on T-P0 with 6 milestone commits planned. Progress artifacts at `agent-workspace/02-outputs/T-P0/`.
- `rova-haiku-scout` delivered `05-research/design-md-and-ui-stack-2026-04.md` — already committed.

---

## Known gotchas + lessons learned

1. **Migration numbering.** Existing `infra/supabase/migrations/` has 005–022 populated. T-P0 added 023–025. The brief initially said 016–018; implementer caught the collision (Q1). **Always `ls infra/supabase/migrations/` before assigning a new number.**
2. **Sub-agent Bash allowlist.** Sub-agents spawned via the Agent tool do NOT inherit `bypassPermissions`. Each Bash command class needs an explicit entry in `.claude/settings.local.json`. The baseline infra set (git, docker, supabase, npm, python, pytest, uv, file ops, psql, etc.) is already added. If you spawn a new implementer and it blocks on a permission prompt, expand the allowlist first. `.claude/settings.local.json` is gitignored (correct — per-laptop).
3. **App submodule.** `app/` shows as "modified content, untracked content" in `git status`. It's a submodule; don't commit submodule noise at the outer level. Work inside `app/` with its own git if needed.
4. **Two migration directories exist.** `infra/supabase/migrations/` is canonical post-pivot; `app/src/lib/migrations/` contains legacy 001–004 applied via Supabase SQL editor. Do NOT run the legacy set through the CLI — follow the playbook.
5. **Langfuse v3 self-host is fiddly** (ClickHouse dep). Pre-warned stuck zone — if an implementer hits 3 failures, planner should write a `langfuse-self-host.md` playbook before retry.
6. **LangGraph Postgres checkpointer schema** — copy upstream SQL verbatim from `langgraph-checkpoint-postgres`, do not invent.
7. **LiteLLM + Langfuse callback wiring** — config layout changes between minor versions; verify against live docs before pinning.
8. **The protocols doc is tight — do not pad it.** The user trims additions that read as bloat. Keep it rule-shaped.

---

## Path map (where to find things)

```
rova/
├── PRINCIPLES.md                              # binding rules
├── CLAUDE.md                                  # project context (annotated post-pivot)
├── app/                                       # Next.js 16 (UI being replaced in P2)
├── rova-agent/                                # FastAPI + LangGraph runtime (post-T-P0)
├── infra/
│   ├── supabase/migrations/                   # 005–025
│   ├── litellm/config.yaml                    # gateway role routing (post-T-P0)
│   ├── otel-collector/config.yaml             # (post-T-P0)
│   └── envoy/egress.yaml                      # (post-T-P0)
├── scripts/                                   # build.sh, run-user-flow.sh, etc. (post-T-P0)
├── docker-compose.yml                         # core-OSS stack (post-T-P0)
├── docker-compose.optional.yml                # paid / GPU profiles (post-T-P0)
├── .github/workflows/user-flow.yml            # CI gate (post-T-P0)
├── DEPLOY.md                                  # per-phase deploy (post-T-P0)
│
├── .claude/
│   ├── agents/                                # rova-planner / rova-implementer / rova-haiku-scout / rova-security
│   └── settings.local.json                    # gitignored; Bash allowlist lives here
│
├── agent-workspace/                           # ← pivot-era, live
│   ├── README.md                              # orientation
│   ├── 00-plan/
│   │   ├── 00-mission.md                      # locked product/tech decisions carried forward
│   │   ├── 10-architecture-v2.md              # live architecture
│   │   ├── 20-protocols.md                    # operating protocols
│   │   ├── 30-ui-design-direction.md          # Linear × Bloomberg
│   │   └── 40-handoff-after-wave-1.md         # THIS FILE
│   ├── 01-briefs/
│   │   ├── tickets.md                         # board
│   │   └── T-P0-skeleton.md                   # Wave 1 brief
│   ├── 02-outputs/T-P0/                       # implementer progress
│   ├── 03-context/                            # PRD + design handoff (visual references only)
│   ├── 04-decisions/020-031                   # pivot-era ADRs
│   ├── 05-research/                           # pivot-era reports
│   └── 06-playbooks/                          # institutional memory
│       ├── README.md
│       └── supabase-migrations.md
│
└── agent-workspace-archive-2026-04-25/        # ← frozen, do NOT read unless brief names a file
```

---

## Your first actions as the next agent

1. **Read the 8-item reading order above.** Do not skip.
2. **Check T-P0 landed state**: `git log --oneline main -10` + `ls agent-workspace/02-outputs/T-P0/`. Look for `done.md`'s checkbox completion. If `stuck.md` exists, the handoff from T-P0 is incomplete — the planner must solve + write a playbook before any new wave starts.
3. **Verify green bar**: on the T-P0 branch (or merged-to-main), run `./scripts/run-user-flow.sh`. If it fails, Wave 1 is not actually done — do not start P1.
4. **If Wave 1 is green**, author the P1 brief next. Reference goal: "get me N interview calls" in copy-content mode (job-portal scrape + resume-tailoring + browser-apply + manual-copy fallback). Capability-free. `prereq_spec` per ADR-031. Must produce KPI vector updates and be visible in the operator UI shell.
5. **In parallel with P1**, the P2 UI rebuild can start — the scout report is ready at `05-research/design-md-and-ui-stack-2026-04.md`. Author T-P2-001 "design tokens + shadcn/ui + DESIGN.md + reference operator page" as a parallel workstream.
6. **Before spawning any new implementer**, confirm `.claude/settings.local.json` Bash allowlist covers what the brief will need. Add entries; the file is gitignored so no commit needed.

---

## Open questions (resolve before starting next wave)

- **Should approval mode default be opt-in-automated or opt-in-manual?** ADR-028 / ADR-031 say every action has `copy_payload`; default automated-vs-manual for the first goal screen is UX-material, not yet decided.
- **Target job portals for the P1 reference goal.** Candidates named but not ranked: LinkedIn Jobs, Indeed, Wellfound, Otta, YC WWR, jobright.ai, loopcv. A scout should rank on API/scrape feasibility before P1 brief authoring.
- **Resume-tailoring model choice** — Opus vs Sonnet for per-role rewrites. Tradeoff is cost × quality. Not blocking but needs a call before P1 implementer brief.
- **Supabase local vs Supabase cloud for developer dev loop** — P0 used `supabase start` locally. Some developers may want to point at cloud dev project. Clarify in P1.

---

**End of handoff.** Everything needed to resume is in the paths above. The next agent is equipped.
