# Skill-Library Systems for Self-Improving Agents — April 2026

## TL;DR

- **Voyager's pattern is still the canonical blueprint**: LLM writes code → executes in sandbox → on success, store under a short NL description, embed the description, retrieve top-k by embedding for new tasks. 2025–26 work (SkillFlow, Anthropic Agent Skills) just scales + standardises it.
- **Anthropic Agent Skills (Oct 2025, open-standard Dec 2025)** is now the de-facto file format: a folder with `SKILL.md` + scripts + assets, trigger-based activation. OpenHands, Codex and Letta have all adopted skill-folder conventions on top of it.
- **Self-improvement is real but narrow**: Sakana's Darwin Gödel Machine (May 2025) lifts SWE-bench 20→50% by letting the agent rewrite its own coding tools; it runs strictly sandboxed with human oversight. Not a drop-in for a social-posting agent, but the *fitness → keep-variant* loop is copyable.
- **Sandbox winner for Rova's shape (Python FastAPI, freemium, per-user code exec): E2B**. Firecracker microVM per session, ~150 ms cold start, $100 one-time free credit, ~$0.05/vCPU-hr, well-documented Python SDK. Modal is fine for our *main* runtime but 2–3× more expensive for short agent sandbox bursts.
- **For Rova specifically**: we do NOT need arbitrary code gen in v1. We need a *playbook/skill* library (Markdown SKILL.md + typed params + optional Python snippet) that captures learned outreach tactics per platform. Full code-writing agent is Phase 3.

## Pattern survey

| Project | License | Pattern | Retrieval | Sandbox | Fit for Rova |
|---|---|---|---|---|---|
| Voyager (MineDojo) | MIT | JS fn stored per skill, NL description | OpenAI embed top-5 by desc | Minecraft env | Blueprint only; copy the curriculum + retrieval loop |
| SWE-agent / OpenHands SDK | MIT | `~/.openhands/skills/installed/<name>/` + `.installed.json`; install/enable/disable lifecycle API | trigger-string / context injection (no vector by default) | Docker / Daytona | **High** — copy directory layout + metadata format |
| MetaGPT / CAMEL | MIT | Role-based, no durable skill store | n/a | n/a | Low |
| AutoGen v0.4 | MIT | `Tool` registry in code; no filesystem store | n/a | n/a | Low |
| LangGraph | MIT | Checkpointer for state; tools are static Python | app-level | app-level | **We're already using it** — add custom `skill_store` node |
| Letta (ex-MemGPT) | Apache-2.0 | Programmatic tool calling (Dec 2025): agents author + persist tools; memory blocks | Letta-managed archival memory | Letta-hosted / self | Medium — interesting for tool-authoring; heavy dep |
| Anthropic Agent Skills | Open standard | Folder: `SKILL.md` + scripts + assets, trigger activation | name/desc-triggered; vector via SkillFlow add-on | user's choice | **Adopt the folder format** |
| SkillFlow (arXiv 2504.06188) | MIT | Vector retrieval over Agent-Skills folders | pgvector / faiss over SKILL.md | user's choice | **Adopt retrieval recipe** |
| Darwin Gödel Machine (Sakana) | MIT | Lineage tree of agent variants; fitness = benchmark score; keeps all ancestors | empirical fitness | Docker + humans | Inspirational; copy the archive-of-variants idea for prompt/tool evolution |

## Recommended approach for Rova

**Directory layout** (lives in `rova-agent/skills/`):

```
rova-agent/skills/
  linkedin/
    connection_note_tech_recruiter/
      SKILL.md              # trigger, inputs, outputs, prereqs, author, version
      template.jinja        # asset
      validator.py          # optional typed check
    dm_sequence_warm_intro/
      SKILL.md
      steps.json
  instagram/
    collab_dm_first_touch/
      SKILL.md
      template.jinja
```

`SKILL.md` frontmatter (YAML): `name, platform, goal_type, triggers[], inputs, outputs, prereqs, version, author (agent|human), created_run_id, promoted_at`.

**DB schema** (new migration `016_skills.sql`):

```sql
create table skills (
  id uuid pk,
  slug text unique,           -- linkedin/connection_note_tech_recruiter
  platform platform_type,
  goal_type agent_goal_type,
  version int,
  status text check in ('generated','reviewed','promoted','deprecated'),
  path text not null,         -- filesystem path
  skill_md text,              -- cached content
  embedding vector(768),      -- over SKILL.md description+triggers
  metadata jsonb,             -- frontmatter
  source_run_id uuid refs agent_runs,
  author text,                -- agent|user-email
  outcome_stats jsonb,        -- {uses, success, reply_rate, last_used_at}
  created_at, promoted_at, deprecated_at timestamptz
);
create index on skills using hnsw (embedding vector_cosine_ops);
```

**Retrieval** (SkillFlow-style): embed task plan + platform context with Gemini embedding-001 → cosine top-5 where `status in ('reviewed','promoted')` → inject SKILL.md bodies into prompt.

**Sandbox**: **E2B** for any agent-authored Python that must execute (validators, scrapers). Modal stays the primary Rova runtime. `skill.execute()` spawns an E2B sandbox with the skill folder mounted read-only, 60 s timeout, no outbound network except allow-listed domains, output captured to `agent_observations.outcome`.

**Promotion workflow**: `generated` (agent wrote it, first use) → `reviewed` (passed 3 runs with ≥80% outcome success AND human or guardrail pass on content) → `promoted` (human-approved, usable without rechecking) → `deprecated` (replaced or outcome_stats regressed). Only `reviewed`/`promoted` skills enter retrieval. Demotion triggers auto-write a `lesson` memory row (migration 007 kind).

## Three hard risks

1. **Skill poisoning / prompt injection via scraped content.** Outreach targets' public bios can contain instructions that end up inside a skill. Mitigation: skills are code/templates, never raw scraped text; all external text flows through guardrail classifier before being stored as persona/memory, never as a skill.
2. **Outcome-feedback loop collapses into one dominant skill.** Voyager's own failure mode — retrieval keeps picking the same top-1 and diversity dies. Mitigation: enforce exploration epsilon in retrieval (10% of runs use a random reviewed skill), and cap `outcome_stats.uses` weight.
3. **PII leakage across tenants via shared promoted skills.** If we ever share skills across users, any prompt-text with names/emails leaks. Mitigation: skills are scoped `user_id` by default; a skill only becomes `global` after an automated PII scrub + human review; RLS enforces scope.

## Copy-adapt sources

- OpenHands skill folder + lifecycle API: https://github.com/OpenHands/software-agent-sdk (`skills/` module, MIT) — copy directory layout + metadata json.
- Voyager retrieval loop: https://github.com/MineDojo/Voyager (`voyager/agents/skill.py`, MIT) — copy embed-on-add + cosine top-k.
- SkillFlow retrieval paper/code: https://arxiv.org/abs/2504.06188 — adopt recipe, not code.
- Anthropic Agent Skills format: https://github.com/anthropics/skills (open standard) — use `SKILL.md` frontmatter verbatim.
- DGM lineage archive: https://github.com/jennyzzt/dgm (MIT) — copy `archive/` variant-tracking pattern if we do Phase-3 self-improvement.
- E2B Python SDK: https://e2b.dev/docs — primary sandbox integration.

Sources:
- [Voyager paper](https://arxiv.org/abs/2305.16291)
- [Voyager repo](https://github.com/MineDojo/Voyager)
- [OpenHands Skill docs](https://docs.openhands.dev/sdk/guides/skill)
- [OpenHands SDK paper (Nov 2025)](https://arxiv.org/abs/2511.03690)
- [Letta programmatic tool calling](https://www.letta.com/blog/letta-v1-agent)
- [Darwin Gödel Machine (Sakana)](https://sakana.ai/dgm/)
- [DGM arXiv 2505.22954](https://arxiv.org/abs/2505.22954)
- [SkillFlow 2504.06188](https://arxiv.org/abs/2504.06188)
- [AI Code Sandbox Benchmark 2026](https://www.superagent.sh/blog/ai-code-sandbox-benchmark-2026)
- [Daytona vs E2B 2026 (Northflank)](https://northflank.com/blog/daytona-vs-e2b-ai-code-execution-sandboxes)
- [Modal pricing 2026](https://www.morphllm.com/modal-pricing)
