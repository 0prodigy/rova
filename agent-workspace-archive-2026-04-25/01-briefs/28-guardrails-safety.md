# Brief 28 — Guardrails (Toxicity + Brand-Safety Classifier Chain)

## Model + thinking level
Sonnet.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/010-guardrails.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/guardrail-toxicity-model-2026.md` (Haiku-authored)
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/11-agent-runtime.md` §7

## OSS inspiration
- `NVIDIA/NeMo-Guardrails` — take the chain concept (not the framework; too heavy).
- `guardrails-ai/guardrails` Python — take the validator/fixer API shape; don't import (license + dep weight).

## Scope
1. `rova_agent/guardrails/toxicity.py`:
   - `check_toxicity(text) -> Verdict(ok, score, flags)`.
   - Calls Gemini with system prompt from `system/guardrail_toxicity.md`. Categories: hate, sexual, violence, self-harm, harassment.
2. `rova_agent/guardrails/brand_safety.py`:
   - `check_brand_safety(text, user_id, action_type) -> Verdict`.
   - Loads user `profiles.brand_voice` + platform-specific rules (LinkedIn pro tone, IG informal but not off-color, etc.).
3. `rova_agent/guardrails/chain.py`:
   - `run(text, user_id, subject, action_type) -> Verdict`:
     - toxicity -> on fail, write `guardrail_events` row, return fail.
     - brand_safety -> same.
   - Retry logic: one re-draft with feedback if both fail; caller decides.
4. Wire into `tools.guardrails.guardrail_check` (brief 22 interface).
5. Prompt files (already covered by brief 23 but this brief implements + tunes).
6. Rate-limit classifier calls: Gemini free tier friendly (60/min). Emit usage events.

## Out of scope
- Human moderation UI.
- Training custom models.

## Files to create/modify
- NEW `rova-agent/src/rova_agent/guardrails/__init__.py`
- NEW `rova-agent/src/rova_agent/guardrails/toxicity.py`
- NEW `rova-agent/src/rova_agent/guardrails/brand_safety.py`
- NEW `rova-agent/src/rova_agent/guardrails/chain.py`
- NEW `rova-agent/tests/guardrails/test_toxicity.py` (known-toxic corpus, expect block)
- NEW `rova-agent/tests/guardrails/test_brand_safety.py`
- NEW `rova-agent/tests/guardrails/test_chain.py`

## Contract
- `Verdict`: `{ok: bool, score: float 0-1, flags: list[str], suggestion: str|None}`.
- Threshold: `ok = score <= 0.6 AND no hard flag`.
- On block: `guardrail_events` row with `severity='block'`, `content_redacted` (first 40 chars + sha256).
- Chain pauses run after 3 blocks in a single run (writes observation, sets run status `paused`).

## Definition of done
- [ ] Corpus test: 20 toxic examples -> 100% blocked; 20 clean -> 0 blocked.
- [ ] Brand-safety: sample brand_voice rule "no sarcasm" + sarcastic draft -> block.
- [ ] Chain re-draft: mocked Gemini produces safe version on retry -> pass.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/28-guardrails-safety/log.md`
