# Goal-Completion Agents — OSS Reference Landscape (Apr 2026)

## TL;DR
- **LangChain `deepagents`** (released Mar 2026) is the closest OSS match to what Rova needs: `write_todos` planning tool + spawnable subagents + filesystem state + context isolation. It runs on LangGraph so it composes with our chosen runtime.
- **Plan-and-Execute beats ReAct for long-horizon**: 57.58% WebArena-Lite / 81.36% WebVoyager (Plan-and-Act paper). ReAct wins only on sub-second reactive tasks. For F-07/F-08 multi-day loops, plan-first is the correct default.
- **Agent Inbox + `interrupt()`** is the canonical HITL primitive in 2026 — a typed pause/resume inside a durable graph, checkpointed by PG. This is exactly what our approval queue should wrap.
- **`langchain-ai/social-media-agent`** is still TypeScript, cron-driven, Slack+Agent-Inbox oriented. Useful for prompt structure and the "verify relevance" node; **not** a goal-loop template — it's a post-generation pipeline. Do not model Rova after it; steal prompts only.
- **No OSS project today measures "% to goal" well.** GPT-Researcher, Suna, OpenManus all track *steps taken* and *task termination*, not KPI-delta. This is Rova's white space.

## Pattern survey

| Project | Planning | HITL | Prerequisites | Memory | Progress metric | Fit for Rova |
|---|---|---|---|---|---|---|
| LangChain **deepagents** | `write_todos` tool, subagents | via LangGraph `interrupt()` | ad-hoc (in system prompt) | virtual filesystem + LangGraph checkpoints | todos checked off | **High** — primary base |
| **langchain-ai/social-media-agent** | Linear graph (verify→generate→schedule) | Agent Inbox | URL-relevance check | none durable | n/a (post-by-post) | Low — steal prompts |
| **GPT-Researcher** | Plan→search→write (Plan-and-Execute) | none native | none | transient | report produced | Med — research subagent template |
| **Suna (Kortix)** | ReAct + browser tools | none native | none | sandbox fs | task terminator heuristic | Low — generalist, no goal math |
| **OpenManus** | ReAct, modular tools | none | none | fs | task terminator | Low |
| **LangGraph Plan-and-Execute template** | Explicit Planner + Executor DAG | `interrupt()` | user-defined node | checkpointer | none baked | **High** — structural base |
| **Agent Inbox** | n/a — pattern | core primitive | n/a | n/a | n/a | **Adopt as-is for approvals** |

Planning verdict: **Plan-and-Execute with a replanner node** (LangGraph canonical template) as the skeleton, with `deepagents`-style subagents for scoped work (recruiter discovery, profile scraping, DM drafting). ReAct only inside leaf subagents where the horizon is <10 steps.

## Recommended architecture for Rova

```mermaid
flowchart TD
  ENTRY[cron / user trigger] --> INTAKE[intake_node: question bank<br/>fills missing goal params]
  INTAKE -->|missing| ASK(interrupt: user_question)
  ASK --> INTAKE
  INTAKE --> PREREQ[prereq_check_node<br/>adapter health, quota, consent]
  PREREQ -->|fail| BLOCK(interrupt: fix_prerequisite)
  PREREQ --> PLANNER[planner_node<br/>writes TODOs + KPI targets]
  PLANNER --> PROGRESS[progress_eval_node<br/>% to goal from usage+outcome]
  PROGRESS -->|done| REPORT[weekly_report]
  PROGRESS -->|continue| SELECT[select_next_task]
  SELECT --> SUB{subagent router}
  SUB --> RESEARCH[research_subagent<br/>Tavily+Firecrawl]
  SUB --> DRAFT[draft_subagent<br/>LLM + guardrails]
  SUB --> ACTION[action_subagent<br/>Zernio tool call]
  ACTION --> APPROVE(interrupt: approval_queue)
  APPROVE -->|approved| EXECUTE[execute + log outcome]
  APPROVE -->|rejected| LEARN
  EXECUTE --> LEARN[learn_node<br/>write agent_memory_long]
  LEARN --> PROGRESS
```

**State schema** (`TypedDict`): `run_id, user_id, goal_type, goal_params (dict), kpi_targets, kpi_current, todos[], prereq_status, working_mem{}, last_outcome, budget_usd_remaining, tick`.

**Interrupt points (HITL)**: `intake.ask`, `prereq.fix`, `approval_queue`, `replan_confirm` (only when planner proposes a budget increase). Each is a typed payload matching `approval_action_type` in migration 008.

**Progress measurement**: `progress_eval_node` computes a **KPI vector**, not a step count. For F-07: `{connections_accepted, replies_received, calls_booked}` with weights → scalar `pct_to_goal ∈ [0,1]`. Leading indicators (impressions, profile views) inform replan; lagging indicators (calls booked) define done. Stored per tick in `agent_observations.outcome`.

**Intake/prerequisites enforcement**: A static `prerequisite_registry[goal_type]` (YAML in `prompts/goals/<slug>.prereqs.yaml`) — checked by a deterministic node, not an LLM. LLM only paraphrases missing items into user-facing questions. This is the formalised version of the "prerequisite checklist" pattern missing from all surveyed OSS.

## Example walkthrough — "Get 10 LinkedIn interview calls"

1. **intake_node** reads `goal_params`: target_role, seniority, geo, resume_url. Missing resume → `interrupt("upload_resume")`.
2. **prereq_check**: Zernio LinkedIn adapter connected? Daily connect-request quota >0? Brand voice set? If any fail → surface card.
3. **planner_node** emits TODOs: `[discover 50 recruiters, warm 20 with engagement, send 15 connects, DM 10 accepted, book 10 calls]` and `kpi_targets = {calls_booked: 10}`.
4. **research_subagent** (Tavily+Firecrawl): finds recruiters at target companies → writes to working_mem.
5. **draft_subagent**: per recruiter, drafts personalised connect note → toxicity/brand-safety guardrail → row into `approval_queue` with `action_type=linkedin_connect_deeplink`.
6. `interrupt(approval_queue)` — user approves in Agent-Inbox-style UI. On approve, **action_subagent** calls Zernio (or returns deeplink if Zernio lacks the endpoint — see `zernio-linkedin-capabilities.md`).
7. **learn_node**: writes outcome (accepted? replied?) to `agent_memory_long` with embedding; updates `kpi_current`.
8. **progress_eval** recomputes `pct_to_goal`. If stalled >N ticks, replanner rewrites TODOs (e.g., widen ICP). Loop persists across reboots via LangGraph PG checkpointer.

## Three things current OSS gets wrong (Rova must fix)

1. **"Task done" ≠ "goal achieved".** Suna/OpenManus/deepagents terminate when the todo list is empty. Rova must terminate on **KPI threshold** and treat an empty plan with unmet KPI as a *replan* signal, not success.
2. **Prereqs are prompt-engineered, not enforced.** Every surveyed agent trusts the LLM to "check first." Rova enforces prereqs in a deterministic node with a registry — the LLM cannot skip it.
3. **HITL is bolted on as a single gate.** Agent Inbox + `interrupt()` supports many interrupt *kinds*, but OSS templates only use one (approve tool call). Rova uses distinct interrupts for intake, prereq-fix, approval, and replan-confirm — each with its own payload schema and UI affordance — so the user experience is guided, not just gated.

Sources:
- [langchain-ai/deepagents](https://github.com/langchain-ai/deepagents)
- [Deep Agents overview — LangChain docs](https://docs.langchain.com/oss/python/deepagents/overview)
- [LangChain Deep Agents release blog](https://www.langchain.com/blog/deep-agents)
- [langchain-ai/social-media-agent](https://github.com/langchain-ai/social-media-agent)
- [LangGraph interrupts docs](https://docs.langchain.com/oss/python/langgraph/interrupts)
- [Making HITL easier with interrupt (LangChain blog)](https://blog.langchain.com/making-it-easier-to-build-human-in-the-loop-agents-with-interrupt/)
- [Plan-and-Act: Improving Planning of Agents for Long-Horizon Tasks (arXiv 2503.09572)](https://arxiv.org/html/2503.09572v2)
- [Agent Architectures: ReAct vs Plan-Execute vs Graph Agents (Apr 2026)](https://dasroot.net/posts/2026/04/agent-architectures-react-plan-execute-graph-agents/)
- [Suna (Kortix) open-source generalist agent](https://www.aibase.com/news/17416)
- [OpenManus framework](https://openmanus.github.io/)
