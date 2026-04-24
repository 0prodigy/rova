# Brief 23 — Versioned Prompt Library (Agno `description` + `instructions` conventions)

## Model + thinking level
Sonnet, extended thinking for prompt design.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/11-agent-runtime.md` §6
- `/Users/prodigy/prodigy/social-agent/PRINCIPLES.md` §6 (terse)
- `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/linkedin-outreach-playbook-2026.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/agno-production-patterns-2026.md` §5
- PRD: `/Users/prodigy/prodigy/social-agent/tmp/sai-handoff/social-ai-agent/project/uploads/second-prd.md` (F-07, F-08 sections)

## OSS inspiration
- `langchain-ai/social-media-agent/src/agents/*/prompts.ts` — structure, prerequisite checklists, do/don't.
- Agno cookbook `cookbook/02_agents/` — idiomatic `description` + `instructions` phrasing.

## Scope
1. Prompt tree under `rova-agent/src/rova_agent/prompts/`. Agno uses three slots per Agent/Team:
   - **`description`** — one sentence on what the agent is / does (used by Team leader when choosing members).
   - **`instructions`** — terse imperative list (the agent's "system prompt").
   - **`goal`** (Team) — the overall objective passed by the leader.

   Files:
   - `system/terse_agent.md` — strict JSON-output clause appended to every Agent's `instructions`.
   - `system/guardrail_toxicity.md`, `system/guardrail_brand_safety.md`.
   - `goals/f07_linkedin_interview/leader.md` — Team leader instructions.
   - `goals/f07_linkedin_interview/discoverer.md`, `drafter.md`, `actor.md` — per-member instructions.
   - `goals/f08_instagram_collab/leader.md`, `discoverer.md`, `drafter.md`, `actor.md`.
   - `drafts/linkedin_connect_note.md`, `linkedin_warmup_comment.md`, `linkedin_followup_dm_day4.md`, `..._day8.md`, `..._day14.md`.
   - `drafts/instagram_warmup_comment.md`, `instagram_collab_dm.md`.
   - `reflect/weekly_report.md`, `reflect/learn.md`.
   - `discover/linkedin_recruiter_search.md`, `discover/instagram_brand_search.md`.

2. Prompt registry (`prompts/registry.py`):
   - Scan directory at boot; sha256 per file; upsert into `prompt_versions`; mark newest active.
   - `get_prompt(prompt_id) -> str` returns active body.
   - `render(prompt_id, **vars) -> (str, id, version)` via Jinja2.
   - Helper `build_agent(role, goal_slug, tools, storage) -> agno.agent.Agent` that sets `description` + `instructions` from the rendered prompts.

3. Every goal/leader/member prompt MUST include:
   - Prerequisite checklist (bullet list).
   - Rate-limit reminders (quote playbook).
   - Output-schema clause ("emit JSON matching this schema").
   - "Never narrate" directive.
   - Safety directives (toxicity + brand-safety bounds).

4. Draft prompts constrain character counts (LinkedIn note 200, comments ≤300, DMs ≤500). Schema includes `char_count`.

## Out of scope
- Agent/Team wiring (briefs 24, 25).
- Langfuse prompt upload.
- Non-English variants.

## Files to create/modify
- NEW files above under `rova-agent/src/rova_agent/prompts/`.
- NEW `rova-agent/src/rova_agent/prompts/registry.py`
- NEW `rova-agent/tests/prompts/test_registry.py`
- NEW `rova-agent/tests/prompts/test_render.py`
- NEW `rova-agent/tests/prompts/test_build_agent.py`

## Contract
- Front-matter on every prompt file:
  ```
  ---
  id: goals/f07_linkedin_interview/drafter
  description: One-sentence agent description used as Agno `description`.
  slot: instructions   # or description | goal
  variables: [user_brand_voice, account_handle, rate_limits_json]
  ---
  ```
- Registry hot-reloads only at boot.
- `build_agent` returns an `agno.agent.Agent` with `description` and `instructions` populated; tools and storage injected by caller.

## Definition of done
- [ ] Registry loads N prompts and writes N rows to `prompt_versions`.
- [ ] Render test: substituting variables produces expected string.
- [ ] `build_agent('drafter', 'f07_linkedin_interview', tools=[...], storage=...)` returns a working Agno Agent that emits a ≤200-char valid JSON payload on `agent.run()` with a fake model.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/23-agent-prompts/log.md`
