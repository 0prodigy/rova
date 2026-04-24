# ADR-030 — Deployment per phase + reusable build/run scripts

**Status:** ACCEPTED — 2026-04-25.
**Owner:** rova-planner.

## Context
User mandate: "As a planner you should have clear point on deployment of our system at each phase we should be able build image and run full user flow via reusable script." Every wave must ship runnable, on a fresh laptop, with core-path invariants intact.

## Decision
Every wave ships the following, and no wave is declared done until all five are green:

### 1. `scripts/build.sh`
Reproducibly builds every deployable image. Inputs: `.env.example` (no secrets). Outputs: tagged local Docker images for each service touched by the wave. Runs `docker buildx build --load` per service; fails loud on any warning. Pinned base images. No `latest` tags.

### 2. `scripts/run-user-flow.sh`
Spins up the full stack via `docker-compose.yml` (core-OSS only — no paid vendor reachable from compose), seeds a test user via a fixed SQL seed file, runs the wave's happy-path end-to-end script (Playwright for UI, `requests` for API), asserts a green exit, tears down. Must pass on a fresh clone with only an LLM API key in env.

### 3. `docker-compose.yml` (core-OSS stack)
Canonical services, each pinned:
- `postgres` (with pgvector extension)
- `redis`
- `inngest` (OSS dev server)
- `litellm` (self-host proxy)
- `langfuse` (self-host) OR compatible OSS trace store — to be picked in ADR-028
- `playwright-worker`
- `rova-agent` (FastAPI)
- `rova-web` (Next.js)
No `modal`, no `e2b`, no `browserbase`, no hosted-Langfuse in compose. Those live in a sibling `docker-compose.optional.yml` that individual users can layer on.

### 4. `DEPLOY.md` per wave
One page, in the wave folder under `agent-workspace/00-plan/waves/WN-<slug>/DEPLOY.md`. Contents:
- What this phase ships (capability list).
- How to run it locally (one command).
- Recommended production target (vendor-agnostic primary + ranked opt-in upgrades).
- Env-var matrix with defaults and which are optional.
- Rollback procedure.

### 5. CI gate
`scripts/run-user-flow.sh` runs headless on every PR. Red = block merge. The CI config lives in `.github/workflows/user-flow.yml`.

## Phase targets (proposed, confirmed per wave)

| Phase | Core scope | Core-OSS stack sufficient? | Production target (primary / opt-in) |
|-------|-----------|----------------------------|--------------------------------------|
| P0 | Skeleton control plane + Inngest + LiteLLM + Postgres + Langfuse-OSS | yes | any VPS + self-hosted Supabase-compat / managed Supabase |
| P1 | One goal F-07 end-to-end, local Docker sandbox | yes | same primary / opt-in Modal for dedicated tier |
| P2 | Second goal F-08 + skill registry v1 | yes | same |
| P3 | Observability + operator UI (Supabase Realtime) | yes | same / opt-in hosted Langfuse |
| P4 | Billing live (Razorpay) + daily USD cap | yes (test-mode) | same |
| P5 | BYOK + PAYG + margin on platform-key | yes | same |

## Consequences
- Every implementer ticket authored after 2026-04-25 inherits a sub-requirement: extend `scripts/build.sh` and `scripts/run-user-flow.sh` to cover the new path. No exception.
- `docker-compose.yml` is a product artifact, not a dev convenience. Breaking it breaks the ship-bar.
- Opt-in paid vendors never appear in the core compose file. Attempting to add one triggers CI failure.
- Production deploy target per phase is advisory, not coupled — users can deploy the same images anywhere that runs Docker.

## Alternatives considered
- **"Figure out deploy at the end."** Rejected — violates user mandate.
- **Per-service ad-hoc scripts.** Rejected — doesn't exercise the full user flow.
- **Nix / Bazel builds.** Rejected — too much surface area for v1; Docker is the lingua franca.

## References
- `PRINCIPLES.md` §3 feature-completeness rule.
- `agent-workspace/00-plan/10-architecture-v2.md` §0 core-path invariant, §4.11.
