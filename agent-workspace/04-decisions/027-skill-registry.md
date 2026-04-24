# ADR-027 — Skill registry + promotion pipeline

**Status:** ACCEPTED — 2026-04-25.
**Owner:** rova-planner.
**Depends on research:** `skill-library-systems.md`, `openclaw-and-karpathy-autoresearch.md`.

## Context
Founder's core vision: the agent writes reusable skills (scripts/playbooks) and does not regenerate them every session. Research-preferred: Anthropic's `SKILL.md` folder standard + OpenHands install pattern + pgvector retrieval + sandboxed execution (ADR-022). openClaw Gateway and ClawHub patterns are OSS reference material we copy, not a service we depend on.

## Decision
**Rova skills follow the Anthropic SKILL.md folder standard, live in the skill registry as DB rows pointing at Storage folders, and execute in the DockerSandbox via the tool dispatcher.**

### Skill shape (on-disk)
```
skills/<skill_slug>/
  SKILL.md           # name, description, inputs, outputs, prerequisites, examples
  skill.py           # entry point (def run(inputs: dict) -> dict)
  resources/*.md     # optional reference docs
  tests/*.py         # optional pytest files
```
- Frontmatter in `SKILL.md` mirrors Anthropic's spec: `name`, `description`, `license`, `inputs` (JSONSchema), `outputs` (JSONSchema), `prerequisites` (list of capability strings), `risk_class` (enum).
- Skills are Python-first in v1. Other languages deferred.

### Registry tables
- `skills` — `id, slug, version, status, scope, owner_user_id?, storage_path, description, embedding, risk_class, auto_promote, created_at, updated_at`.
  - `status`: `generated | reviewed | promoted | deprecated`.
  - `scope`: `user` (private, requires `owner_user_id`) or `shared` (cross-user, `owner_user_id NULL`).
  - `embedding`: vector(768) of the description + examples; IVFFlat index, metadata pre-filter on `scope`.
- `skill_runs` — append-only log of every skill execution (run_id, skill_id, version, inputs_hash, outputs_hash, success, cost_usd, duration_ms).
- RLS: users can read any `shared`+`promoted` skill, only their own `user`-scope skills. Service role writes only.

### Lifecycle
1. **generated** — skill authored by an agent (or human) during a run. Stored in `user` scope. Not yet discoverable in shared search.
2. **reviewed** — automated checks pass (lint, unit test if present, risk-class-appropriate gates, no secrets, no unsafe imports). Still `user` scope.
3. **promoted** — cross-user promotion, same gate as ADR-026 shared-knowledge promotion: ≥3 concordant artifacts from distinct users + PII scrub + moderator LLM. Moved to `shared` scope.
4. **deprecated** — superseded or broken. Kept for audit; not returned by discovery.

### `auto_promote` flag
- Per skill *class* (determined by risk_class + shape), a boolean at registration time. Only low-risk, pure-compute skills with passing tests can `auto_promote = true` — the promotion step is scheduled without waiting for the concordance count. This keeps throughput up on safe utility skills (text formatters, fact lookups) while still requiring the gate for outreach/posting/scraping classes.

### Discovery + execution
- Retrieval at run-time: the planner tool `skills.search(query, scope)` returns top-K by embedding + BM25 metadata. Pre-filters on `scope` and `status = 'promoted'` for shared.
- Execution: selected skill is materialized into the DockerSandbox, `run(inputs)` called, outputs validated against the skill's output schema by the tool dispatcher. Failures blacklist the skill for the run and write a `correction` to user memory.
- Idempotency: `skill_runs` keyed on `(run_id, tick, skill_id, inputs_hash)`.

### openClaw pattern credit
- We copy openClaw's SKILL.md resolution logic and tiered-Docker execution pattern (MIT). Attribution in `rova-agent/src/rova_agent/skills/README.md`. We do **not** depend on openClaw's Gateway service.

## Alternatives considered
1. **Hand-rolled skill format.** Rejected — violates OSS-first.
2. **Plain Python package registry.** Rejected — no metadata, no retrieval, no lifecycle.
3. **Hosted openClaw (ClawHub).** Rejected — violates core-path invariant. Compatible registry format leaves future interop open.

## Consequences
- `shared_skills` from ADR-026 is this `skills` table with `scope='shared'`. Single table.
- A `skills` Storage bucket mirrors the on-disk layout; RLS policies match scope.
- A planner-side guardrail: the LLM cannot invoke a non-`promoted` shared skill. It can read and reference user-owned generated skills for its own runs only.
- Promotion workflow is its own scheduled Inngest function, running nightly.

## References
- Anthropic SKILL.md: https://docs.anthropic.com/en/docs/build-with-claude/skills (live at time of writing — scout to re-verify before T-P2 ticket)
- `agent-workspace/05-research/skill-library-systems.md`
- `agent-workspace/05-research/openclaw-and-karpathy-autoresearch.md`
