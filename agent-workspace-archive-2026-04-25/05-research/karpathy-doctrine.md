# Karpathy Doctrine → Rova Design Directives

Research synthesis for Rova architecture. Primary sources 2023–2026.

## TL;DR

- **We are in the *decade* of agents, not the year.** Jagged capability + "march of nines" means full autonomy is a 10-year problem; ship partial autonomy with an explicit human-in-loop slider.
- **Context engineering > prompt engineering.** The moat is what goes *into* the window per step, not clever wording. Treat context assembly as a first-class subsystem.
- **Tools + scaffolding beat fine-tuning for v1.** Fine-tune only once a curated, LLM-linted knowledge base exists; until then lean on structured context + tool calls.
- **LLMs are ghosts, not animals.** They have anterograde amnesia and jagged competence — persist memory externally, don't trust in-session "learning."
- **Build for agents, not just humans.** Expose markdown docs, llms.txt, curl-shaped APIs so our own agent (and third-party agents) can operate the product.

## Directive table

| # | Directive | Source (date) | How it applies to Rova |
|---|---|---|---|
| 1 | Build a "suit, not a robot." Every agent action has an autonomy slider (suggest / approve / auto) per action-type. | [YC AI Startup School keynote, 17 Jun 2025](https://www.youtube.com/watch?v=LCEmiRjPEtQ) | Our `approval_queue` must support per-`action_type` autonomy (connect/comment/DM/post) — already in migration 008; enforce it in the agent loop, don't just store it. |
| 2 | Treat context assembly as engineering. Version it, measure it, budget tokens per step. | [Karpathy tweet, 25 Jun 2025](https://x.com/karpathy/status/1937902205765607626) | `rova-agent` gets a `context/` module: retrieval + compaction + budget enforcement. Log per-step token budget into `usage_events`. |
| 3 | Ship **partial autonomy**; full autonomy is a 10-year problem ("march of nines"). | [Dwarkesh interview, 17 Oct 2025](https://www.dwarkesh.com/p/andrej-karpathy) | F-07/F-08 v1 stops at "draft queued for approval" by default; auto-send only after measurable per-user reliability unlocks it. No "fire and forget" marketing copy. |
| 4 | Prefer tool use + scaffolding to fine-tuning. Fine-tune later, only from a curated knowledge base. | [VentureBeat on Karpathy's LLM-KB, Oct 2025](https://venturebeat.com/data/karpathy-shares-llm-knowledge-base-architecture-that-bypasses-rag-with-an) | v1 = typed LangGraph tools + structured memory. Brand voice = markdown knowledge base in `agent_memory_long`, not a fine-tune. |
| 5 | Run agents close to the user's data/secrets, not a cloud swarm. | [2025 LLM Year in Review](https://karpathy.bearblog.dev/year-in-review-2025/) | Single-tenant run context: every agent step carries `user_id`; no cross-user batching, no shared memory. RLS on every memory table (already specified). |
| 6 | Claude Code is the proof-of-concept: a loopy tool-use agent on a persistent substrate. Copy the loop shape. | [2025 LLM Year in Review](https://karpathy.bearblog.dev/year-in-review-2025/) | LangGraph loop = `plan → tool → observe → reflect → checkpoint`. Use the Postgres checkpointer so a crash resumes at the last committed step (PRINCIPLES §2). |
| 7 | Jagged intelligence: terse, structured output + hard schemas beat free-form reasoning. | [YC Startup School, Jun 2025](https://www.youtube.com/watch?v=LCEmiRjPEtQ) | Every node returns a typed `{thought, action, outcome}` — aligns with PRINCIPLES §6 anti-verbosity + F-10 observations. Reject free-text from tools. |
| 8 | Anterograde amnesia: durable memory must live outside the model. | [2025 LLM Year in Review](https://karpathy.bearblog.dev/year-in-review-2025/) | `agent_memory_short` (session, TTL'd) + `agent_memory_long` (pgvector, append-only, attributable). Do not rely on long-context "remembering." |
| 9 | Build for agents consuming your product. Ship `llms.txt`, markdown docs, curl-able APIs. | [YC Startup School, Jun 2025](https://www.youtube.com/watch?v=LCEmiRjPEtQ) | Publish `rova.com/llms.txt` + `/api/v1/*` plain-REST + markdown API docs. Our own `rova-agent` consumes the same surface (dogfood). |
| 10 | RL "sucks supervision through a straw" — rich outcome data > scalar rewards. | [Dwarkesh, Oct 2025](https://www.dwarkesh.com/p/andrej-karpathy) | `agent_observations.outcome` is a typed JSON (engagement, reply, block, edit-distance), not a score. Feed diffs of user-edited drafts back as corrections in `agent_memory_long` (kind=`correction`). |
| 11 | Evals > vibes. Every feature ships with one end-to-end probe hitting real/test-mode services. | [Software 3.0 talk, Jun 2025](https://www.ycombinator.com/library/MW-andrej-karpathy-software-is-changing-again) | Matches PRINCIPLES §3. One E2E per feature; Langfuse scoring on every agent run. |
| 12 | Verifiable rewards (RLVR) is where capability spikes — pick verifiable sub-goals. | [2025 LLM Year in Review](https://karpathy.bearblog.dev/year-in-review-2025/) | Decompose F-07 into verifiable checks: "is this a real recruiter profile?", "does this DM reference a real job post?" Each = a deterministic tool/guardrail, not a judgment call by the LLM. |
| 13 | Versioned prompts in-repo, not in a vendor dashboard. | [Software 3.0 talk](https://www.latent.space/p/s3) | `rova-agent/prompts/goals/*.md` checked into git; `prompt_versions` table is the *runtime cache*, not the source of truth. |
| 14 | Don't anthropomorphize — LLMs are ghosts summoned from internet text. Design for *their* failure modes, not human ones. | [Dwarkesh, Oct 2025](https://www.dwarkesh.com/p/andrej-karpathy) | Guardrails target LLM-shaped failures: hallucinated URLs, fabricated recipient names, prompt-injection from scraped content. Toxicity classifier is necessary but not sufficient. |
| 15 | Industry has realized <10% of LLM potential; the product surface (not the model) is the bottleneck. | [2025 LLM Year in Review](https://karpathy.bearblog.dev/year-in-review-2025/) | Optimize the autonomy-slider UX, the approval queue, the observation log — that's the moat. Don't spend v1 cycles on custom models. |

## Three things Karpathy would flag as wrong with common agent platforms today

1. **"Agent swarms in the cloud" theater.** Most platforms demo dozens of parallel agents with no durable memory, no per-user isolation, no verifiable rewards. Rova avoids this: one run, one user, checkpointed, observable.
2. **Prompt bloat instead of context engineering.** Teams stuff 20k tokens of boilerplate per turn "just in case." Rova must budget context per node and log token usage — bloat is a latent cost bug.
3. **Dead buttons / fake autonomy.** UIs with "Auto-pilot" toggles wired to brittle loops that silently fail. PRINCIPLES §3 already bans this; tie every action-type to an explicit reliability gate before auto mode unlocks.

## Open questions Karpathy has not answered (we must decide)

- **How do you price jagged agents?** Cost per successful outcome vs per LLM call vs per seat — Karpathy hasn't laid out a commercial model. Rova has to pick (proposal: seat + metered overages on `usage_events`).
- **What's the right approval-queue UX when autonomy is partial?** Card stack? Inbox? Diff view? No canonical answer in Karpathy's writing.
- **When does a user's memory graduate into a fine-tune?** Karpathy hints at eventual fine-tuning on "linted" knowledge bases but no threshold. We defer — v1 is 100% context + memory retrieval.
- **How do we detect a "ghost gone wrong" before the user does?** Karpathy describes the failure mode (jagged, confidently wrong) but offers no monitoring pattern. Rova needs an anomaly layer on `guardrail_events` + outcome regressions.

Sources:
- [Software Is Changing (Again) — YC AI Startup School, 17 Jun 2025](https://www.youtube.com/watch?v=LCEmiRjPEtQ)
- [Latent Space transcript + slides](https://www.latent.space/p/s3)
- [Karpathy tweet on context engineering, 25 Jun 2025](https://x.com/karpathy/status/1937902205765607626)
- [2025 LLM Year in Review, Dec 2025](https://karpathy.bearblog.dev/year-in-review-2025/)
- [Dwarkesh Podcast — AGI is still a decade away, 17 Oct 2025](https://www.dwarkesh.com/p/andrej-karpathy)
- [VentureBeat on Karpathy's LLM-KB architecture, Oct 2025](https://venturebeat.com/data/karpathy-shares-llm-knowledge-base-architecture-that-bypasses-rag-with-an)
- [YC Library index page](https://www.ycombinator.com/library/MW-andrej-karpathy-software-is-changing-again)
