# ADR-023 — Browser automation

**Status:** STUB.
**Owner:** rova-planner.
**Depends on research:** `social-platform-stack.md`.

## Context
Agent needs browser access for research, cold outreach, and platforms without clean APIs. Core path must run with self-hosted Playwright / browser-use; Browserbase is an OPTIONAL paid upgrade.

## Options considered
1. **Self-hosted Playwright + browser-use (OSS)** — core default.
2. **Browserbase (paid)** — OPTIONAL upgrade for managed headless-at-scale.
3. **Puppeteer/Selenium** — rejected; Playwright is the current OSS leader.

## Decision
TBD. Preferred: option 1 core, option 2 behind flag.

## Consequences
TBD.

## References
- `agent-workspace/05-research/social-platform-stack.md`
