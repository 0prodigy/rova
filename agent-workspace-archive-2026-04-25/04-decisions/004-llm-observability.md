# ADR 004 — LLM Observability: Langfuse

## Context
User asked for a "Braintrust-like" tool. Braintrust is paid and closed. We need LLM trace, scoring, prompt versioning under freemium rule.

## Decision
**Langfuse Cloud** free tier (50k observations/month). Self-host option retained for scale.

## Consequences
- Native LangGraph integration via `langfuse-langchain` callback.
- Prompt versioning can live in both repo and Langfuse; CI check keeps in sync.
- Free tier supports ~500 agent runs/month at estimated 100 observations each — enough for 100–500 paid users in v1.

## Alternatives rejected
- **Braintrust** — paid, violates freemium rule.
- **LangSmith** — LangChain-only; costs beyond free tier quickly; overlap with LangGraph vendor; we want separable.
- **Phoenix (Arize)** — solid but less ergonomic Python SDK; smaller community; Langfuse Python SDK v3 is more polished.
