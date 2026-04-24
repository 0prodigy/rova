# ADR-023 — Browser automation

**Status:** ACCEPTED — 2026-04-25.
**Owner:** rova-planner.
**Depends on research:** `social-platform-stack.md`.

## Context
Many goals need live browser access: research, sites without clean APIs, LinkedIn cold outreach, IG DM warm-up. Core-path invariant: must run with self-hosted OSS; paid managed-headless (Browserbase) is an opt-in upgrade.

## Decision
**Self-hosted Playwright worker (OSS) as the core browser surface. `browser-use` (OSS) as the LLM-driven browser control layer on top. Browserbase as an opt-in adapter.**

### Core stack
- `playwright-worker` service in `docker-compose.yml`. Image baked from the official `mcr.microsoft.com/playwright/python:v1.xx-jammy` pinned tag. One pool shared across runs; isolation via per-context browsers (each context = one run's scratch space).
- `browser-use` (pinned version) drives the browser from agent tools. Exposes high-level primitives — navigate, click-by-text, fill, extract, screenshot. Agent LLM never writes raw Playwright code; it emits typed tool calls that `browser-use` executes.
- Persistence of login state: encrypted per-user storage of cookie jars + localStorage, keyed by `(user_id, platform)`, decrypted only in the worker process. Rotation: forced re-auth when cookies expire; no cookie ever leaves the worker in logs or traces.
- Recording: every browser action is recorded as a thought/action/outcome triple; screenshots on failure attached to `agent_observations`.

### Optional adapter: `BrowserbaseClient`
- Implements the same `Browser` protocol. Selected when `BROWSERBASE_API_KEY` is present and the user's tier allows it. Falls back silently to Playwright-worker if absent.

### Safety
- Per-user rate limits on each platform, enforced in the tool dispatcher (not in browser-use) so switching engines doesn't bypass the cap.
- Brand-safety + toxicity gates run on any *generated* content before browser-use types it. `PRINCIPLES.md §2` binding.
- Every browser session is scoped to the sandbox egress allow-list (ADR-022). The sandbox cannot navigate to arbitrary URLs.

## Alternatives considered
1. **Selenium.** Rejected — Playwright is the current OSS leader in reliability and speed.
2. **Puppeteer-only.** Rejected — Python-first runtime; Playwright has first-class Python.
3. **Stagehand (Browserbase's OSS lib).** Considered — `browser-use` is more active in Apr 2026 and doesn't require Browserbase. Revisit annually.
4. **Browser MCP server.** Rejected as primary — valuable for dev tooling, not the shape we need for durable agent runs.

## Consequences
- The playwright image is the heaviest in the compose file (~2 GB). `scripts/build.sh` caches aggressively.
- Login-state persistence requires a migration: new table `browser_sessions` (user_id, platform, encrypted_state, expires_at). RLS enforced.
- If `browser-use` upstream breaks, we copy its core classes in-tree per `PRINCIPLES.md §4`.

## References
- `agent-workspace/05-research/social-platform-stack.md`
- Playwright Python: https://playwright.dev/python/
- browser-use: https://github.com/browser-use/browser-use
