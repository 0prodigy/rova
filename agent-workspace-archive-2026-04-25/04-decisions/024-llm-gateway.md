# ADR-024 — LLM gateway + BYOK + model routing

**Status:** STUB.
**Owner:** rova-planner.
**Depends on research:** `control-data-plane-and-billing.md`.

## Context
Every LLM call must be metered, rate-limited, cost-capped, and route by task (Opus planning, Sonnet execution, Haiku classify, content-gen with fallback). Users may BYOK (pass-through) or use platform key (with margin). Core-path invariant: self-host, OSS only.

## Options considered
1. **LiteLLM Proxy self-host (OSS)** — core default. Redis-Stream meter + Upstash-ratelimit OSS.
2. **Direct provider SDKs** — rejected; loses uniform metering, BYOK, fallback.
3. **OpenRouter (paid aggregator)** — OPTIONAL upgrade; duplicates LiteLLM capabilities.

## Decision
TBD. Preferred: LiteLLM self-host core.

## Consequences
TBD.

## References
- `agent-workspace/05-research/control-data-plane-and-billing.md`
