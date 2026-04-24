# Social Platform Stack — Post-Zernio Research

*Last updated: 2026-04-24 • Author: research agent (Haiku)*

## TL;DR

- **No single OSS tool replaces Zernio for our two v1 goals.** Postiz and Mixpost are **scheduler-only** — they publish feed posts but do not do LinkedIn connection requests or Instagram DMs, which are the *entire point* of F-07 and F-08.
- **LinkedIn's official API has no public "send connection request" or "send DM" endpoint** (since 2015, partner-only). Any programmatic connect/DM today goes through a cookie/session-based third-party (Unipile, LinkupAPI, ConnectSafely) or browser automation.
- **Instagram's Messaging API only allows replies within a 24-hour window** — no cold DM outreach via the sanctioned API. F-08 cold-outreach therefore *requires* either (a) paid wrapper like Ayrshare/Unipile (still session-auth under the hood) or (b) browser automation on our own infra.
- **Recommended stack:** Postiz (AGPL) embedded as our feed-publishing engine for 8 public-post platforms; **Unipile** as the LinkedIn-actions backend for F-07 (paid, ~€49/mo/10 accounts, but it *actually sends invites/DMs*); **browser-use + Browserbase** as the Instagram-DM fallback for F-08 with explicit ToS warning + per-user opt-in.
- **Build a thin Python adapter layer** (`rova-agent/adapters/`) behind an ABC so the agent never depends on the concrete backend. Zernio stays live in the TS app until the Python adapters ship; flip per-capability, not per-platform.

## Capability Matrix

Columns: **Postiz** (self-host, AGPL-3.0) · **Mixpost** (MIT core, PRO paid one-time) · **Direct API** (official platform) · **Unipile** (paid wrapper, session auth) · **Ayrshare** (paid API) · **Browser-auto** (browser-use / Stagehand / Skyvern)

| Platform × Action | Postiz | Mixpost | Direct API | Unipile | Ayrshare | Browser-auto |
|---|---|---|---|---|---|---|
| LinkedIn post | yes | PRO only | yes (partner) | yes | yes ($149/mo) | yes |
| LinkedIn **connect request** | **no** | **no** | **no** (closed) | **yes** | no | yes (ToS risk) |
| LinkedIn **DM** | no | no | no (closed to most) | **yes** | yes (Business) | yes (ToS risk) |
| LinkedIn comment | partial | no | yes (partner) | yes | yes | yes |
| LinkedIn analytics | basic | PRO | yes (partner) | partial | yes | scrape |
| Instagram post | yes | PRO | yes (Graph, Business) | yes | yes | yes |
| Instagram **DM (cold)** | **no** | **no** | **no** (24h window) | partial | partial | **yes (ToS risk)** |
| Instagram DM (reply ≤24h) | no | no | **yes** | yes | yes | yes |
| Instagram follow/like | no | no | no | no | no | yes (ToS risk) |
| Instagram analytics | partial | PRO | yes (Graph) | no | yes | scrape |
| Twitter/X post | yes | yes | yes ($200/mo Basic) | yes | yes | yes |
| Twitter DM | no | no | yes (Basic+) | yes | yes | yes |
| Bluesky post/DM | yes | no | yes (free, AT-proto) | no | yes | yes |
| Facebook page post | yes | yes | yes | yes | yes | yes |
| Threads post | yes | no | yes (Meta) | no | yes | yes |
| YouTube upload | yes | no | yes (free quota) | no | yes | n/a |
| TikTok post | yes | PRO | yes (approved apps) | no | yes | yes |
| Pinterest pin | yes | PRO | yes | no | yes | yes |
| Reddit post | yes | no | yes (free) | no | yes | yes |
| Mastodon post | yes | yes | yes (free) | no | yes | yes |

## Recommended Stack

**Primary: hybrid, per-capability routing.**

| Capability | Primary | Fallback | Why |
|---|---|---|---|
| Feed posting (all 11 platforms) | **Postiz self-host** (Modal + Postgres) | Direct platform SDK | AGPL-3.0, 30+ providers already written, we self-host so AGPL is fine (we're not redistributing). Saves ~6 months of adapter work. |
| LinkedIn connect + DM (F-07) | **Unipile** (paid, per-account) | browser-use on Browserbase | Unipile is the only sanctioned-ish path with a real SLA. €49/mo minimum is acceptable for v1; pass cost to user (BYO account). |
| Instagram DM cold outreach (F-08) | **browser-use + Browserbase** (opt-in, per-user session) | Unipile IG (when stable) | No sanctioned path exists. Must be explicit opt-in with ToS warning in Settings; rate-limit hard (≤20 DMs/day/account). |
| Instagram DM reply-only | **Meta Graph API direct** | — | Free, sanctioned, 200/hr. Used for conversational follow-up once target replies. |
| Bluesky | **Direct AT Protocol** | — | Already wired, free, open. |
| Twitter, Threads, FB, YT, TikTok, Pinterest, Reddit, Mastodon feed | **Postiz** | Direct SDK | Covered by Postiz. |
| Analytics | **Platform-direct Graph/API** + Postiz reads | Scrape (Firecrawl) | Don't build analytics store; query on-demand and cache. |

**License note on Postiz (AGPL-3.0):** because we run it as an internal service and don't expose its UI to users, the AGPL network clause doesn't force us to open-source Rova. We must still publish any modifications to Postiz itself if we deploy a forked version. Safer: run upstream Postiz unmodified and call its HTTP API from `rova-agent`.

## Adapter Interface (Python)

```python
# rova-agent/src/rova_agent/adapters/base.py
from typing import Protocol, Literal, TypedDict, Optional
from datetime import datetime

Platform = Literal["linkedin","instagram","twitter","bluesky","facebook",
                   "threads","youtube","tiktok","pinterest","reddit","mastodon"]

class PostResult(TypedDict):
    platform_post_id: str
    url: Optional[str]
    posted_at: datetime

class Capability(TypedDict):
    supported: bool
    backend: str            # "postiz" | "unipile" | "direct" | "browser"
    rate_limit_per_day: int
    requires_user_session: bool
    tos_risk: Literal["none","low","medium","high"]

class SocialAdapter(Protocol):
    platform: Platform
    def capabilities(self) -> dict[str, Capability]: ...
    async def post(self, user_id: str, content: str, media: list[bytes] = []) -> PostResult: ...
    async def send_dm(self, user_id: str, target: str, body: str) -> PostResult: ...
    async def send_connection_request(self, user_id: str, target: str, note: str) -> PostResult: ...
    async def follow(self, user_id: str, target: str) -> None: ...
    async def comment(self, user_id: str, target_post_id: str, body: str) -> PostResult: ...
    async def get_analytics(self, user_id: str, post_id: str) -> dict: ...
    async def health(self, user_id: str) -> dict: ...  # rate-limit remaining, session valid
```

Every method that isn't supported raises `CapabilityUnsupported`; agent queries `capabilities()` before attempting. `platform_adapter_state` table (migration 012, already exists) tracks per-(user, platform, capability) health, rate-limit, last-success.

Concrete adapters: `LinkedInUnipileAdapter`, `InstagramBrowserAdapter`, `InstagramGraphAdapter` (reply-only), `BlueskyDirectAdapter`, `PostizAdapter` (polymorphic, handles post-only for 8 platforms).

## Migration Plan (Zernio → adapters)

1. **Week 0 (no downtime):** Keep Zernio live. Ship `rova-agent/adapters/base.py` + `PostizAdapter` deployed alongside. Feature-flag `ADAPTER_BACKEND=zernio|postiz` per capability per user.
2. **Week 1:** Self-host Postiz on Modal + Supabase Postgres. Run shadow mode — every post sent via Zernio is also dry-run'd through Postiz, diff compared, logged.
3. **Week 2:** Flip feed-posting for new users to Postiz. Existing users stay on Zernio. Monitor `agent_steps.outcome` error rates.
4. **Week 3:** Ship `LinkedInUnipileAdapter` (F-07 unblocked). Gate behind "Advanced LinkedIn" toggle + user's Unipile key.
5. **Week 4:** Ship `InstagramBrowserAdapter` (F-08). Opt-in-only, Browserbase session per user, clear ToS warning.
6. **Week 5:** Migrate existing users' feed posting off Zernio. Deprecate Zernio dependency. Keep `zernio_api_key` column for rollback for one release.
7. **Week 6:** Drop Zernio client code. Kill `tmp/zernio-node/` reference clone.

## Risks

1. **ToS violation for Instagram browser automation** — Meta can ban user accounts. Mitigate: explicit opt-in modal, per-user residential proxy (Browserbase), hard daily cap, stop on first CAPTCHA.
2. **Unipile dependency** — single vendor for LinkedIn. Mitigate: adapter pattern makes swap trivial; LinkupAPI + ConnectSafely are ready fallbacks.
3. **Postiz AGPL contagion** — only if we modify + redistribute. Mitigate: run unmodified upstream, talk to it over HTTP.
4. **LinkedIn anti-automation escalation** — LinkedIn actively fights session-API wrappers. Invite caps (80-100/day) are real and may tighten. Plan for graceful degradation ("drafts ready, user clicks to send").
5. **Cost creep** — Unipile (€49+/mo) + Browserbase (~$40/mo baseline) + LLM spend adds up fast per active agent user. Enforce tier gating on F-07/F-08 from day 1.
6. **Postiz self-host ops burden** — another service to keep running. Modal handles it but adds a Postgres consumer. Consider Postiz Cloud (paid) if ops cost exceeds ~$30/mo of engineer time.
7. **Mixpost eliminated** — MIT but the free tier lacks LinkedIn/Instagram; PRO is a one-time Laravel license that doesn't fit our Python stack. Not recommended.

## Sources

- [Postiz GitHub (AGPL-3.0)](https://github.com/gitroomhq/postiz-app) · [Postiz docs](https://docs.postiz.com/providers/linkedin)
- [Mixpost GitHub (MIT core)](https://github.com/inovector/mixpost) · [Mixpost PRO pricing](https://mixpost.app/pricing)
- [LinkedIn API 2026 guide (ConnectSafely)](https://connectsafely.ai/articles/linkedin-api-complete-guide-2026) · [Unipile LinkedIn invite API](https://www.unipile.com/send-invitations-using-linkedin-api-from-your-software-application/) · [Unipile pricing](https://www.unipile.com/pricing-api/)
- [Instagram Graph API 2026 (Elfsight)](https://elfsight.com/blog/instagram-graph-api-complete-developer-guide-for-2026/) · [IG DM rate limits (CreatorFlow)](https://creatorflow.so/blog/instagram-api-rate-limits-explained/) · [IG DM compliance (Chatimize)](https://chatimize.com/instagram-dm-rules/)
- [Ayrshare pricing](https://www.ayrshare.com/pricing/) · [Ayrshare messenger APIs](https://www.ayrshare.com/social-media-messenger-apis/)
- [Browser-use vs Stagehand (Skyvern blog)](https://www.skyvern.com/blog/browser-use-vs-stagehand-which-is-better/) · [Skyvern GitHub](https://github.com/Skyvern-AI/skyvern)
