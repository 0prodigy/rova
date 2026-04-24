# ADR-021 — Social platform stack + Zernio exit sequencing

**Status:** ACCEPTED — 2026-04-25.
**Owner:** rova-planner.
**Depends on:** ADR-031 (capability doctrine — platforms are accelerators), `agent-workspace/05-research/social-platform-stack.md`.

## Context
User mandates total exit from Zernio. Under ADR-031, platforms are now accelerators, not prerequisites — which changes both risk profile and sequencing. No existing user base to protect means we can rip Zernio in one shot rather than dual-run. F-07 ("10 interview calls") and F-08 ("IG brand collabs") must both complete end-to-end in **copy-content mode** before any platform-automation work starts.

## Decision

### 1. Oneshot Zernio removal (user directive)
Because there is no live user base to preserve, Zernio is **removed in one shot** as part of P0/P1, not migrated. Specifically:
- `ZERNIO_API_KEY` env removed.
- `app/src/lib/zernio.ts` + all `app/src/app/api/zernio/**` routes deleted.
- `rova-agent/src/rova_agent/adapters/providers/*_zernio.py` deleted.
- `profiles.zernio_api_key` column dropped (migration).
- All Zernio-specific UI (account-connect tile, settings Zernio-API-key card) removed.
- Any Zernio-sourced connected-account rows are truncated (no preservation; no users to protect).

### 2. `SocialAdapter` protocol stays (for the accelerator capabilities)
```python
class SocialAdapter(Protocol):
    platform: Platform
    capabilities: set[Capability]
    async def connect(self, user_id: UUID) -> AuthSession: ...
    async def post(self, req: PostRequest) -> PostResult: ...
    async def dm(self, req: DMRequest) -> DMResult: ...
    # Every adapter MUST also expose:
    async def preview(self, req: ActionRequest) -> CopyPayload: ...
```
Every adapter implements `preview()` that returns a `CopyPayload` (text + destination URL + any media) regardless of whether the capability is connected. This is the copy-content fallback mandated by ADR-031 — it exists even for disconnected users.

### 3. Platform implementation sequencing — goal-driven, not platform-driven
Under ADR-031 priority is **goals, not platforms.** The new wave plan is:
- **P1 goal-first wave:** ship a capability-free reference goal end-to-end (proposed: "get me N interview calls" via job-portal scrape + browser-apply + resume-tailoring + copy-content outreach). No platform adapter required.
- **Then, in parallel and independent of each other**, these platform capabilities land as accelerator tiles:

| Capability | Core path | Opt-in upgrade |
|------------|-----------|----------------|
| **Bluesky** | Direct AT Protocol client (OSS `atproto` Python) | — |
| **Instagram + Facebook** | Meta Graph API direct, **one-time user re-auth** (no Zernio-goodwill migration) | — |
| **LinkedIn** | `browser-use` + self-hosted Playwright (ADR-022/023). Loud failure surface when anti-automation triggers. | Unipile (paid) |
| **Twitter/X** | Direct v2 API + OAuth 2.0 | — |
| **Job portals** (capability-free goal mechanism) | `browser-use` + targeted scrapers for 3–5 portals (to be chosen in P1 scout) | — |
| **Google Search Console, Meta Business, Analytics** | Access-request flow per ADR-031 — agent drafts the request, user approves | — |

Order within the parallel band is dictated by which goals users actually set, not by our guess. No platform is on the critical path for v1 ship.

### 4. LinkedIn specifically (user answer "1a" + fallback rule)
- **browser-use is the core-path LinkedIn adapter.** Core-path invariant stays clean.
- **Unipile is the opt-in paid upgrade** surfaced in UI when (a) the user opts into it or (b) browser-use repeatedly hits anti-automation blockers for this user.
- **Universal copy-content fallback** is always present, so a LinkedIn-disconnected user can complete F-07 end-to-end by copying draft messages and confirming sends. This is the ship-fast path.
- Anti-automation blockers surface loudly in the operator UI per ADR-031.

### 5. Meta token strategy (user answer "2")
- **No migration.** Zernio-held Meta tokens are discarded with Zernio removal.
- First-use of Meta capabilities triggers a fresh Meta OAuth flow (Graph API v21.0+). One-time, transparent, no coupling to Zernio's cooperation.

## Consequences
- P0/P1 tickets add a **Zernio rip ticket** (T-P0-zernio-rip) with migration + route deletion + env removal.
- The platform-accelerator waves (IG/Meta, Twitter, LinkedIn, Bluesky) are independent workstreams started in parallel after P1 is green.
- The flagship reference goal for P1 is **"get me N interview calls"**, completable in copy-content mode without a single connected social account. F-07 PRD stays, but the v1 ship bar is this capability-free path.
- F-08 (IG collabs) remains v1 scope but its ship-bar is also copy-content-first; IG adapter is an accelerator added when the IG wave lands.
- Every adapter must implement `preview()` — PR review blocks if missing.

## Alternatives considered
1. **Dual-run Zernio during migration.** Rejected — user confirmed no users to protect, oneshot is simpler and honest.
2. **Platform-first sequencing.** Rejected — contradicts ADR-031.
3. **Unipile as LinkedIn core default.** Rejected — violates core-path invariant for v1 LinkedIn flows; kept as opt-in upgrade.
4. **Skip LinkedIn entirely in v1.** Rejected — it's still a high-value accelerator even if not required.

## References
- ADR-031 capability doctrine.
- `agent-workspace/05-research/social-platform-stack.md`
- Prior ADR-006 (archived) — superseded.
- User directive 2026-04-25 answers (1a, 2b, 3: goal-driven not platform-driven).
