# CLAUDE.md — Rova agent workspace guide

## Post-pivot (2026-04-25)

This repo was pivoted from a Zernio-based social scheduling tool to a
**generic goal-completion agent platform**.

**For architecture and planning context:** see
`agent-workspace/00-plan/10-architecture-v2.md`.

**Pre-pivot content** lives in `agent-workspace-archive-2026-04-25/` — it is
archived and must not be modified.

**`app/` (Next.js dashboard):** Pre-pivot content still applies to `app/`
only until the UI rebuild in P2. The `app/CLAUDE.md` applies within that
directory. Note that `app/` is now tracked as regular source (not a git
submodule) after T-P0 M4.

## Key ADRs to read first

- ADR-020: LangGraph replaces Agno as agent runtime
- ADR-021: Zernio removed oneshot (no live users)
- ADR-022: Envoy egress deny-all + allow-list
- ADR-024: LiteLLM self-hosted proxy (sole LLM egress)
- ADR-026: Inngest OSS as durable workflow trigger
- ADR-028: Langfuse v3 self-host for observability
- ADR-030: Deployment doctrine (docker-compose OSS stack)
- ADR-031: Capability doctrine (platform adapters are accelerators, not prereqs)

All ADRs are in `agent-workspace/04-decisions/`.

## Core-path invariant

Rova's required path works with **only one LLM API key + OSS self-host**.
No paid vendor on the required path. Platform adapters (LinkedIn, Instagram, etc.)
are optional accelerators that ship in P5.

## Running locally

```bash
./scripts/run-user-flow.sh   # Full E2E smoke goal
./scripts/dev-up.sh          # Start stack only
```

## Testing

```bash
cd rova-agent && uv run pytest -q   # Python unit tests
cd app && npm run build             # Next.js build check
cd app && npm run lint              # ESLint
```
