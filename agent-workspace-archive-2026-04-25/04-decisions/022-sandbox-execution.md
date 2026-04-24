# ADR-022 — Sandbox & execution environment

**Status:** STUB.
**Owner:** rova-planner.
**Depends on research:** `control-data-plane-and-billing.md`, `openclaw-and-karpathy-autoresearch.md`.

## Context
Agents run user-scoped and agent-authored code per tick. Must be isolated, idempotent, and bounded. Core-path invariant: runs on a laptop with just Docker, no paid vendor. Three tiers target: shared queue → dedicated-per-user → dedicated-per-agent.

## Options considered
1. **Local Docker sandbox (OSS)** — core default. Per-tick container, no host FS mount, egress allow-list.
2. **E2B Sandbox (paid)** — OPTIONAL upgrade for shared-pool tier.
3. **Modal Functions (paid)** — OPTIONAL upgrade for dedicated tiers.
4. **openClaw tiered-Docker patterns** — study and copy, do not depend on openClaw-as-a-service.

## Decision
TBD. Preferred: Docker-local as core; E2B + Modal behind capability flags.

## Consequences
TBD.

## References
- `agent-workspace/05-research/control-data-plane-and-billing.md`
- `agent-workspace/05-research/openclaw-and-karpathy-autoresearch.md`
