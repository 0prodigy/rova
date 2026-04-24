# ADR-022 — Sandbox & execution environment

**Status:** ACCEPTED — 2026-04-25.
**Owner:** rova-planner.
**Depends on research:** `control-data-plane-and-billing.md`, `openclaw-and-karpathy-autoresearch.md`, `skill-library-systems.md`.

## Context
Agent-authored code (skills) and agent tool calls that touch the network must run in an isolated, idempotent, bounded sandbox. Core-path invariant: sandbox must run with just Docker on a laptop — no paid vendor reachable. Three tiers of compute are targeted (shared queue → dedicated-per-user → dedicated-per-agent), but v1 ships only the shared path and leaves the tiering hooks in place.

## Decision
**Local Docker as the core sandbox. A thin `Sandbox` protocol fronts it. Paid tiers are opt-in adapters.**

### Core adapter: `DockerSandbox`
- Per-tick ephemeral container. Image built from a minimal Python 3.12 base + the Rova tool SDK. No persistent volumes. No host FS mount.
- Network: egress allow-list per run, enforced by a sidecar `egress-proxy` (Envoy) that the sandbox routes through; direct internet is blocked. Allow-list is authored by the planner LLM in `prereq_spec` and stored on `agent_runs.egress_allowlist`.
- Resource caps per tick: CPU 1 core, RAM 1 GB, wall-clock 120s, disk 512 MB tmpfs. Breached caps → tick fails → retry policy in Inngest decides resumption.
- No secrets inherited from host env. Secrets arrive via a short-lived, run-scoped token that the in-sandbox SDK exchanges with the control plane for specific capabilities (e.g. "post on behalf of user X on platform Y for 60s").
- Idempotency: every side-effectful tool call carries `(run_id, tick, action_id)`; control plane dedupes before hitting external API.

### Optional adapters (OPT-IN, capability-flagged)
- `E2BSandbox` — paid, managed, faster cold-start. Chosen for the shared-queue tier when a user's load warrants it. Not on the required path.
- `ModalSandbox` — paid, dedicated per user/agent. Chosen for the dedicated compute tier. Not on the required path.

### Selection
`Sandbox` is selected per run by a simple policy in the control plane:
1. User's tier and explicit preference.
2. Availability of the corresponding vendor env var (if absent → fall through to `DockerSandbox`).
3. Never fail hard — if a paid adapter is mis-configured, log and fall back to Docker.

## Alternatives considered
1. **Host-process execution.** Rejected — isolation and egress control insufficient.
2. **Firecracker microVMs.** Rejected for v1 — ops surface too large; Docker matches the OSS-laptop invariant.
3. **openClaw-as-a-service.** Rejected — violates core-path invariant. We **copy the SKILL.md resolution pattern and tiered-Docker patterns** from openClaw (MIT) with attribution. We do not depend on their hosted service.

## Consequences
- `docker-compose.yml` gains a `sandbox-builder` service that bakes the per-tick image from a pinned Dockerfile. The image tag is deterministic (content hash) so CI cache hits.
- `egress-proxy` (Envoy) service is added. Default policy: deny-all except LiteLLM proxy + control-plane tool endpoints.
- The `Sandbox` protocol lives in `rova-agent/src/rova_agent/sandbox/protocol.py`. `DockerSandbox` is the only impl in v1.
- Tool-call idempotency is enforced centrally, not per-tool — every tool call flows through `rova-agent/src/rova_agent/tools/dispatcher.py` which stamps `action_id` and checks the dedup ledger before execution.
- The laptop-developer flow is: `scripts/run-user-flow.sh` builds the sandbox image once, runs ticks against it. No cloud required.

## References
- `agent-workspace/05-research/control-data-plane-and-billing.md`
- `agent-workspace/05-research/openclaw-and-karpathy-autoresearch.md` — SKILL.md + tiered-Docker patterns copied (with attribution)
- `agent-workspace/00-plan/10-architecture-v2.md` §4.4
