# openClaw + Karpathy (LLM Wiki & autoresearch) — Consolidated Research

> Fetch note: `openclaw.ai` root and the Karpathy gist HTML were blocked by WebFetch permissions. The `github.com/openclaw/openclaw` README and `github.com/karpathy/autoresearch` README were fetched successfully via WebFetch. Gaps for the gist and marketing site were filled via WebSearch summaries (cited inline). No verbatim quotes are fabricated — where a quote is given, its source URL is the one the quote was observed on.

---

## Section 1 — openClaw

**What it is.** OpenClaw is a **self-hosted, MIT-licensed OSS personal-AI-assistant framework** — not a hosted SaaS, not an Anthropic product. Originally released Nov 2025 as "Clawdbot" by Austrian developer Peter Steinberger, renamed to OpenClaw in Jan 2026. It has grown to ~250k–363k GitHub stars in ~60 days, making it one of the fastest-growing OSS agent frameworks (https://github.com/openclaw/openclaw, https://www.mindstudio.ai/blog/what-is-openclaw-ai-agent).

**Architecture.** Single local **Gateway** process (background daemon on laptop/VPS) acting as control plane for sessions, channels, tools, events. The Gateway exposes an **RPC protocol** for remote control and bridges an LLM runtime into 20+ messaging channels (WhatsApp, Telegram, Slack, Discord, iMessage, Signal, Teams, Matrix, etc.). It is **proactive**: heartbeat daemon + cron scheduled tasks, not request/response only (https://github.com/openclaw/openclaw).

**Tool / skill model.** First-class built-in tools: browser, canvas rendering, cron, session management, channel-specific Discord/Slack actions. Skills are bundled/managed/workspace-scoped, registered via **ClawHub**, authored as `SKILL.md` files in the workspace directory (same pattern as Claude Code / Anthropic skills) (https://github.com/openclaw/openclaw).

**Memory / session model.** Multi-agent routing — each agent gets its own **workspace** with isolated sessions; sessions are listable, resumable, and spawnable programmatically. No claim of vector memory out of the box; memory is filesystem- and session-scoped.

**Security.** Tools run on host with full access for the `main` session. Non-primary sessions (group chats) default to `sandbox.mode: "non-main"` with Docker (default), SSH, or OpenShell sandboxes. Inbound DMs treated as untrusted — pairing-based security by default (https://github.com/openclaw/openclaw).

**Model-agnostic.** Anthropic, OpenAI, Gemini, Grok, Mistral, DeepSeek, and any OpenAI-compatible endpoint including Ollama for local (https://www.mindstudio.ai/blog/what-is-openclaw-ai-agent).

**Embedding as a third party.** Gateway RPC is the integration surface. No managed API; you'd either (a) run a Gateway alongside Rova users, or (b) copy the skill/sandbox patterns.

**Verdict for Rova: COPY PATTERNS, DO NOT WRAP.** OpenClaw is a *personal* assistant optimised for messaging UX and single-user workflows. Rova is multi-tenant, server-side, goal-driven. Wrapping OpenClaw would import assumptions that don't fit (local daemon, per-user host tools, messaging-first UI). But the **`SKILL.md` skill format, ClawHub-style skill registry, sandbox.mode tiers (main / non-main / docker), and Gateway-as-control-plane pattern** are directly applicable to Rova's adapter + tool layer.

---

## Section 2 — Karpathy "LLM Wiki" gist

> Raw gist fetch was blocked; the following summary and quotes are drawn from the published gist via search-indexed copies (https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f, https://antigravity.codes/blog/karpathy-llm-wiki-idea-file, https://datasciencedojo.com/blog/llm-wiki-tutorial/).

**What it is.** A short idea file (`llm-wiki.md`) describing a pattern: an LLM incrementally **builds and maintains a persistent wiki** of interlinked markdown instead of re-RAGing raw documents on every query. The user curates sources and asks questions; the LLM does summarising, cross-referencing, filing, and bookkeeping.

**Load-bearing quotes observed on the gist / indexers:**

1. "Obsidian is the IDE; the LLM is the programmer; the wiki is the codebase." (https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)
2. "You never (or rarely) write the wiki yourself — the LLM writes and maintains all of it." (ibid.)
3. The schema file (e.g. `CLAUDE.md` / `AGENTS.md`) "tells the LLM how the wiki is structured, what the conventions are, and what workflows to follow when ingesting sources, answering questions, or maintaining the wiki." (ibid.)
4. Without a compounding wiki, "the LLM is rediscovering knowledge from scratch on every question. There's no accumulation." (ibid.)
5. "You curate sources, ask questions, and think. The LLM handles the whole work summarizing, cross-referencing, filing, and bookkeeping." (ibid.)

**How this lands in Rova.** Memory today (`agent_memory_long`, pgvector) is RAG-style — exactly the failure mode Karpathy flags. The fix: a **per-user compounding wiki** — a structured, interlinked markdown store the agent writes/edits after every run (brand voice, recruiter notes, what-worked/what-didn't, per-goal playbooks). Vector search retrieves *pages* of the wiki, not raw observations. The schema-file pattern maps to a per-user `ROVA.md` that declares wiki conventions and is injected into every agent run.

---

## Section 3 — Karpathy `autoresearch`

Source fetched: https://github.com/karpathy/autoresearch (README).

**Architecture — fixed-budget experiment loop.**

```
      +---------------------+
      |  program.md         |  <-- human research guidelines
      +----------+----------+
                 |
                 v
  +--------------+--------------+        keep
  | Agent: propose train.py diff| ------------> persist train.py + log
  +--------------+--------------+                ^
                 |                               |
                 v                               |
      5-min training run (GPT-style LM)          |
                 |                               |
                 v                               |
      eval: val_bpb  --- better? -----yes--------+
                 |
                 no --> discard diff, iterate
```

**State between ticks:** `val_bpb` (bits-per-byte validation metric), the current best `train.py`, experiment log, prepared dataset/tokenizer.

**Model:** GPT-style LM (default 8 layers, alternating SSSL / L attention windows, Muon+AdamW). Single-GPU.

**Self-learning mechanism:** agent reads `program.md`, proposes code edits, runs a 5-minute training, compares `val_bpb` to previous best, **keeps improvements / discards regressions**, loops. ~12 experiments/hour, ~100/night.

**Scoring:** single scalar `val_bpb`, vocab-size-independent; fixed wall-clock budget keeps different architectures/batch-sizes comparable.

**What to steal for Rova's self-learning layer:**
- **Fixed-budget ticks** (e.g. one outreach "experiment" = N drafts or one campaign run). Makes learning results comparable across runs.
- **Single scalar per tick** (reply-rate, interview-rate, collab-acceptance) that drives keep/discard.
- **`program.md` pattern** per goal — human-written guidelines the agent rereads every tick. Maps cleanly to Rova's `rova-agent/prompts/goals/<goal>.md` with prerequisite checklist.
- **Discard-on-regression** gate before writing to long-term memory, so the memory only accumulates *winning* lessons.

**What to skip:** single-GPU training loop, hyperparameter search semantics, any of the ML-infra specifics — Rova's "experiments" are social actions, not model training.

---

## Section 4 — Synthesis: 8 design moves Rova should adopt

1. **Adopt `SKILL.md` as Rova's tool+skill format.** One folder per skill, a manifest, typed args. Copies OpenClaw/Claude-Code convention and is already familiar to users (https://github.com/openclaw/openclaw).
2. **Build a ClawHub-style internal registry for goal playbooks.** Versioned, per-user-subscribable. Mirrors OpenClaw's skills registry (https://github.com/openclaw/openclaw) and fits PRINCIPLES.md §5 prompt-versioning.
3. **Tiered sandbox model** — `main` (server-side Rova workers, full tool access) vs `non-main` (per-user generated content, passes toxicity/brand-safety before any external action). Direct port of OpenClaw's sandbox.mode (https://github.com/openclaw/openclaw).
4. **Replace raw RAG memory with a compounding per-user wiki.** Agent writes structured interlinked markdown pages (Brand Voice, Recruiter-notes/<handle>, Outcome-playbook/<goal>) each tick; retrieval hits pages not observations. Source: Karpathy LLM Wiki (https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f).
5. **Per-user `ROVA.md` schema file** injected into every agent run — declares wiki conventions + prerequisite checklist. Karpathy gist + PRINCIPLES.md §5 convergence.
6. **Fixed-budget ticks with a single scalar outcome** (e.g. interview-rate for F-07, collab-acceptance-rate for F-08). Drives keep/discard of prompt+policy diffs. Source: autoresearch (https://github.com/karpathy/autoresearch).
7. **"Discard on regression" gate before writing to `agent_memory_long`.** Only tick deltas that *improved* the scalar become durable lessons. Prevents learning from noise. Source: autoresearch (ibid.).
8. **Gateway-style control plane** — a single Rova FastAPI service owns sessions, channels (Zernio adapters), tools, cron, and RPC. Next.js + Inngest both talk to it over a narrow RPC surface. Copies OpenClaw's Gateway pattern (https://github.com/openclaw/openclaw) and satisfies PRINCIPLES.md §5 runtime commitment.

---

### Sources
- https://openclaw.ai/ (root page; WebFetch denied)
- https://github.com/openclaw/openclaw (README; fetched)
- https://www.mindstudio.ai/blog/what-is-openclaw-ai-agent (context)
- https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f (gist HTML; WebFetch denied, raw mirror also denied; content via search-indexed mirrors)
- https://antigravity.codes/blog/karpathy-llm-wiki-idea-file (gist mirror)
- https://datasciencedojo.com/blog/llm-wiki-tutorial/ (gist mirror)
- https://github.com/karpathy/autoresearch (README; fetched)
