# ADR-030 — Deployment per phase + reusable build/run scripts

**Status:** STUB.
**Owner:** rova-planner.
**Depends on research:** none (operational decision).

## Context
User mandate: "As a planner you should have clear point on deployment of our system at each phase we should be able build image and run full user flow via reusable script." Every wave must ship runnable.

## Required artifacts per wave
1. `scripts/build.sh` — builds all deployable images (Next.js control plane + Python agent runtime + any sidecars) reproducibly. Inputs: env file. Outputs: tagged local Docker images.
2. `scripts/run-user-flow.sh` — spins up the full stack via `docker-compose.yml` (core OSS only, no paid vendor), seeds a test user, runs the wave's happy-path E2E, asserts green, tears down.
3. `docker-compose.yml` — Postgres, Redis, Inngest OSS, LiteLLM self-host, Langfuse OSS (or compatible trace store), Playwright worker, FastAPI agent runtime, Next.js control plane.
4. `DEPLOY.md` in each wave folder — one-page: what this phase ships, how to run it, what production target is recommended (vendor-agnostic but with preferred opt-in upgrade listed).
5. CI job that runs `scripts/run-user-flow.sh` headless on every PR.

## Phase targets (proposed — to be confirmed per wave)
| Phase | Core scope | Local stack ok? | Production target |
|-------|-----------|-----------------|-------------------|
| P0 | Skeleton control plane + Inngest + LiteLLM | yes | any VPS + Supabase |
| P1 | One goal F-07 end-to-end, local sandbox | yes | VPS + Supabase + optional Modal |
| P2 | Second goal F-08, skill registry v1 | yes | same |
| P3 | Observability + operator UI | yes | same + optional hosted Langfuse |
| P4 | Billing live (Razorpay) + daily USD cap | yes (test-mode) | same |

## Decision
TBD — to be signed after P0 scripts are demonstrated green on a fresh laptop clone.

## Consequences
Every wave ticket now inherits a "extend `scripts/build.sh` and `scripts/run-user-flow.sh`" sub-requirement. No ticket declares done until both scripts cover its new path.

## References
- `PRINCIPLES.md` §3 feature-completeness rule.
