# ADR 010 — Guardrails: Toxicity + Brand-Safety Classifier Chain

## Context
Every outbound DM, comment, and post must pass safety checks before approval queue / send. User's identity is exposed to prospects and platforms — a toxic or off-brand draft is a real business risk.

## Decision
Two-stage chain, both running before approval enqueue:

1. **Toxicity** — Gemini safety settings enabled on draft prompt (`harm_category_*` thresholds) + post-hoc Gemini classifier using `prompts/system/guardrail_toxicity.md` returning `{score, flags}`.
2. **Brand-safety** — Gemini classifier with user's `profiles.brand_voice` (do/don't list) + platform rules (LinkedIn: no aggressive sales; IG: no impersonation). Returns `{score, flags, suggestion}`.

Both block on `score > 0.6` or any hard flag. On block:
- Write `guardrail_events` row.
- Retry draft once with violation feedback embedded in prompt.
- Second failure -> skip item, write observation, move on.
- 3 violations in a run -> pause run.

Outcome stored so learning loop can down-weight similar prompts.

## Consequences
- Adds ~200ms + small token cost per outbound draft. Acceptable.
- Freemium: uses Gemini free tier; no extra vendor.
- If Gemini safety is too coarse in practice, we can swap brand-safety classifier (brief 28 has provision).

## Alternatives rejected
- **Perspective API** — reliant on Google quota; overlap with Gemini.
- **HuggingFace local model** (e.g., `unitary/toxic-bert`) — adds infra load on Modal; Gemini is already available and free-tier sufficient.
- **No classifier, rely on prompt alone** — violates Principle §2 "guardrails at the agent".

## Research punt
`05-research/guardrail-toxicity-model-2026.md` validates this choice before brief 28 executes.
