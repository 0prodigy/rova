# Agent 23 — Prompt Library Progress Log

## Status: Complete

**Date**: 2026-04-18

## Files created

### Prompt library (`rova-agent/src/rova_agent/prompts/`)

| File | ID | Slot | Variables |
|---|---|---|---|
| `library/system/terse_agent.md` | `system/terse_agent` | instructions | none |
| `library/system/guardrail_toxicity.md` | `system/guardrail_toxicity` | instructions | none |
| `library/system/guardrail_brand_safety.md` | `system/guardrail_brand_safety` | instructions | user_brand_voice |
| `library/goals/f07_linkedin_interview/leader.md` | `goals/f07_linkedin_interview/leader` | instructions | 7 |
| `library/goals/f07_linkedin_interview/discoverer.md` | `goals/f07_linkedin_interview/discoverer` | instructions | 5 |
| `library/goals/f07_linkedin_interview/drafter.md` | `goals/f07_linkedin_interview/drafter` | instructions | 4 |
| `library/goals/f07_linkedin_interview/actor.md` | `goals/f07_linkedin_interview/actor` | instructions | 3 |
| `library/goals/f08_instagram_collab/{leader,discoverer,drafter,actor}.md` | deferred v0.1.0 | — | — |
| `library/drafts/linkedin_connect_note.md` | `drafts/linkedin_connect_note` | instructions | 4 |
| `library/drafts/linkedin_warmup_comment.md` | `drafts/linkedin_warmup_comment` | instructions | 3 |
| `library/drafts/linkedin_followup_dm_day4.md` | `drafts/linkedin_followup_dm_day4` | instructions | 4 |
| `library/drafts/linkedin_followup_dm_day8.md` | `drafts/linkedin_followup_dm_day8` | instructions | 4 |
| `library/drafts/linkedin_followup_dm_day14.md` | `drafts/linkedin_followup_dm_day14` | instructions | 4 |
| `library/drafts/instagram_{warmup_comment,collab_dm}.md` | deferred v0.1.0 | — | — |
| `library/reflect/weekly_report.md` | `reflect/weekly_report` | instructions | 3 |
| `library/reflect/learn.md` | `reflect/learn` | instructions | 3 |
| `library/discover/linkedin_recruiter_search.md` | `discover/linkedin_recruiter_search` | instructions | 4 |
| `library/discover/instagram_brand_search.md` | deferred v0.1.0 | — | — |

### Python modules

- `__init__.py` — public re-exports
- `registry.py` — loads library at boot, exposes `get_prompt`, `render`, `build_agent`
- `checklists.py` — F07_PREFLIGHT / F08_PREFLIGHT in code (mirrors prompt checklist bullets)
- `seed_prompts.py` — idempotent seeder; `python -m rova_agent.prompts.seed_prompts`

### Tests

- `tests/prompts/test_registry.py` — 15 F-07 prompt ids loaded, frontmatter valid, deeplink/trace refs present
- `tests/prompts/test_render.py` — canonical var substitution, missing var raises ValueError
- `tests/prompts/test_build_agent.py` — Agno Agent constructed, description+instructions populated, error cases

### pyproject.toml additions

- `python-frontmatter==1.1.0`
- `jinja2==3.1.5`

## Definition of done checklist

- [x] All 9 core F-07 prompt files exist with valid frontmatter (15 total including system + drafts + reflect + discover).
- [x] Loader renders every prompt with a canonical variable set in a test.
- [x] Seeding script runnable + idempotent (adapts to existing migration 011 schema).
- [x] Every prompt demonstrably fits the terse-thought + trace-schema rule.

## Terse-thought constraint notes

- `leader.md` required careful balancing — it has complex delegation logic but all examples emit exactly one thought + one action.
- `drafter.md` had the most tension: it must explain task-specific char limits and delivery mode while staying action-focused. Resolved by putting rules in a table and examples that stay within one thought/action pair.
