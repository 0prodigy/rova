# ADR-021 — Social platform stack + Zernio exit sequencing

**Status:** STUB.
**Owner:** rova-planner.
**Depends on research:** `agent-workspace/05-research/social-platform-stack.md`.

## Context
User mandates total exit from Zernio. No single OSS replacement covers all 13 platforms. Research recommends a hybrid stack (Postiz self-host for feeds, direct APIs for Bluesky/Meta Graph, Unipile OPTIONAL-paid for LinkedIn, browser-use + self-hosted Playwright for cold DMs). Core-path invariant forbids Unipile on required path.

## Options considered
1. **Rip Zernio immediately** — breaks working flows.
2. **Hybrid with Zernio quarantined behind adapter** — ship replacements one platform at a time; delete Zernio adapter once LinkedIn + Instagram + Bluesky work via alternatives.
3. **Build our own from scratch** — violates OSS-first principle.

## Decision
TBD. Preferred direction: option 2. Sequencing proposal (to be confirmed): (a) Bluesky direct AT Protocol, (b) Meta Graph direct (IG + FB), (c) LinkedIn via browser-use (core) with Unipile as OPTIONAL upgrade, (d) remove Zernio.

## Consequences
TBD.

## References
- `agent-workspace/05-research/social-platform-stack.md`
