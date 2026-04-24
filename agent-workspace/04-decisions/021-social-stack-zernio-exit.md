# ADR-021 — Social platform stack + Zernio exit sequencing

**Status:** PROPOSED — awaiting human sign-off (touches live-user flows).
**Owner:** rova-planner.
**Depends on research:** `agent-workspace/05-research/social-platform-stack.md`.

## Context
User mandate: total exit from Zernio. No single OSS replacement covers all 13 platforms. Live user state today: Zernio is the connection layer for Twitter/LinkedIn/Instagram/Facebook via per-user API keys. Ripping it out before replacements are proven would break working flows. This ADR touches live code and per-user data, which is why it requires explicit sign-off before being ACCEPTED.

## Proposed decision
**Quarantine Zernio behind a `SocialAdapter` implementation; replace one platform at a time with an OSS or direct-API alternative; delete the Zernio adapter once no platform depends on it.**

### Adapter shape
```python
class SocialAdapter(Protocol):
    platform: Platform                # "bluesky" | "linkedin" | "instagram" | ...
    capabilities: set[Capability]     # "connect" | "post" | "dm" | "follow" | "comment" | ...
    async def connect(self, user_id: UUID) -> AuthSession: ...
    async def post(self, req: PostRequest) -> PostResult: ...
    async def dm(self, req: DMRequest) -> DMResult: ...
    # + per-capability methods
```
Existing code paths are refactored behind this protocol without changing behaviour (wave W5-compat). All new platform work goes through the protocol.

### Proposed sequencing
| Order | Platform | Replacement path | Notes |
|-------|----------|------------------|-------|
| 1 | **Bluesky** | Direct AT Protocol client (OSS, `atproto` Python) | Lowest risk, already partially wired in existing code. |
| 2 | **Instagram + Facebook** | Meta Graph API direct (already have tokens via Zernio OAuth — migrate storage, no user re-auth needed) | Moderate risk; requires migration of token storage + re-scoping. |
| 3 | **LinkedIn (core)** | `browser-use` + self-hosted Playwright for connection + DM + post actions (ADR-023) | Highest risk; needs rate-limit + account-safety research before implementer work. |
| 3b | **LinkedIn (opt-in upgrade)** | Unipile paid API (opt-in) | Never on core path. |
| 4 | **Twitter/X** | Direct v2 API + OAuth 2.0 (already partially wired) | |
| 5 | **Remove ZernioAdapter.** | Delete adapter, delete `zernio_api_key` column, remove Zernio env. | After no platform depends on it. |
| 6 | **Postiz self-host (opt-in)** | For users who want a feed-management UI beyond what Rova provides. | Never required for core flows. |

### Migration safety
- Each step ships with a dual-run period: the new adapter runs alongside Zernio behind a per-user feature flag; on parity confirmation, flag flips; Zernio path becomes dead code.
- Token / credential migration is one-way and destructive only after the dual-run confirms success for the given user.
- User-visible UI shows "Migrating to direct connection" for the 24h window the flag is mid-flip. No silent re-auth.

### Out of scope for this ADR
- Threads / TikTok / YouTube / Pinterest — deferred to post-v1 per mission brief. UI tiles show "Coming soon" with no backend.

## Open questions for human sign-off
1. **Cold-outreach on LinkedIn via browser-use** carries account-safety risk (LinkedIn has strong anti-automation). Is this acceptable in v1, or do we want Unipile-paid as the **default** LinkedIn path and document Rova as "BYOK for LinkedIn connection provider"?
2. **Meta token migration** — re-auth vs back-channel token copy. Is user re-auth acceptable, or must we migrate without user action?
3. **Sequencing order** — is Bluesky→Meta→LinkedIn the right order, or should LinkedIn go first because F-07 is the primary v1 goal and its end-to-end is the riskiest path?

## Alternatives considered
1. **Rip Zernio immediately.** Rejected — breaks live users.
2. **Build our own Rova-hosted multi-platform API.** Rejected — scope too large; violates OSS-first.
3. **Stay on Zernio indefinitely.** Rejected — user mandate.

## Consequences (if accepted)
- New `platform_adapters_v2` table or schema extension recording per-user adapter preference + migration status.
- Each step is a wave. Dual-run + flag-flip adds ~1 week per platform.
- LinkedIn via browser-use requires ADR-022 (sandbox) and ADR-023 (browser) to be in place first.
- Final Zernio removal drops `ZERNIO_API_KEY` env, the `zernio.ts` / `zernio.py` clients, `profiles.zernio_api_key`, and several routes.

## References
- `agent-workspace/05-research/social-platform-stack.md`
- Existing code: `app/src/lib/zernio.ts`, `rova-agent/src/rova_agent/adapters/providers/*`
- Prior ADR-006 platform adapter pattern (in archive) — superseded by this.

## Decision log
- 2026-04-25: Proposed. Awaiting human answers to the three open questions above before marking ACCEPTED.
