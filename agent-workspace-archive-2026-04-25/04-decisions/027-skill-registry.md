# ADR-027 — Skill registry + promotion pipeline

**Status:** STUB.
**Owner:** rova-planner.
**Depends on research:** `skill-library-systems.md`, `openclaw-and-karpathy-autoresearch.md`.

## Context
Founder's vision: agents write reusable scripts and don't regenerate them each session. Research-preferred: Anthropic SKILL.md folder standard + OpenHands install pattern + pgvector retrieval + E2B-or-Docker sandbox execution. openClaw Gateway + ClawHub patterns studied for SKILL.md resolution and tiered execution — copy patterns, don't depend on the service.

## Lifecycle
`generated → reviewed → promoted → deprecated`. Per-skill-class `auto_promote` flag. Cross-user promotion gate: ≥3 concordant artifacts + PII scrub + moderator LLM.

## Options considered
1. **Anthropic SKILL.md + pgvector + local-Docker sandbox (core) / E2B (OPTIONAL).** Research-preferred.
2. **Hand-rolled skill format** — rejected, violates OSS-first.
3. **openClaw-as-a-service** — rejected, violates core-path invariant.

## Decision
TBD. Preferred: option 1.

## Consequences
TBD.

## References
- `agent-workspace/05-research/skill-library-systems.md`
- `agent-workspace/05-research/openclaw-and-karpathy-autoresearch.md`
