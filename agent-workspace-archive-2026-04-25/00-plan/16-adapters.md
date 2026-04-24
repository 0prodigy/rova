# Platform Adapter Pattern — Capability-Flag Provider Registry

Status: LOCKED. See ADR-006 and decision update §2.

Adapters are the only component that talks to external platform APIs. Agent tools call adapters; adapters dispatch to **providers** from a runtime registry keyed on `(platform, capability)`.

## 1. Goals

- **Capability-pluggable per platform.** LinkedIn-posts can go via Zernio while LinkedIn-analytics goes via a custom scraper.
- **No silent fallback to paid Zernio endpoints.** Zernio paid APIs require a new ADR before use.
- Enforce per-platform rate limits + normalise identifiers + errors.
- Surface a capability matrix to UI so tiles reflect live reality.

## 2. Base contract (`rova_agent/adapters/base.py`)

```python
class Capability(str, Enum):
    POSTS     = "posts"
    COMMENTS  = "comments"
    DMS       = "dms"
    FOLLOW    = "follow"
    ANALYTICS = "analytics"
    SEARCH    = "search"

@dataclass(frozen=True)
class ProviderMeta:
    name: str
    cost_tier: Literal["vendor_free","vendor_paid","our_compute","platform_free"]

class CapabilityProvider(Protocol):
    meta: ProviderMeta
    async def invoke(self, ctx: CallCtx, op: str, **kwargs) -> Any: ...
    def supports(self, op: str) -> bool: ...

@dataclass(frozen=True)
class AdapterMeta:
    platform: Platform
    display_name: str
    capabilities: dict[Capability, ProviderMeta]   # capability -> the provider that serves it
    rate_limits: dict[str, int]
    coming_soon: bool = False

class PlatformAdapter(ABC):
    meta: AdapterMeta

    def __init__(self, *, user_id: UUID, zernio_account_id: str,
                 registry: ProviderRegistry, state_store: AdapterStateStore): ...

    # Uniform capability surface — dispatches to registered provider.
    async def create_post(...) -> PostRef: ...
    async def send_dm(...) -> DMRef: ...
    async def comment(...) -> CommentRef: ...
    async def like(...) -> None: ...
    async def follow(...) -> None: ...
    async def post_analytics(...) -> PostAnalytics: ...
    async def account_analytics(...) -> AccountAnalytics: ...
    async def search_people(...) -> list[ProspectHit]: ...
```

Unsupported (platform, capability) raises `CapabilityMissing`.

## 3. Provider registry (`adapters/providers/registry.py`)

```python
PROVIDER_REGISTRY: dict[tuple[Platform, Capability], ProviderFactory] = {
    # -------- LinkedIn --------
    (Platform.LINKEDIN, Capability.POSTS):     ZernioProvider.factory,
    (Platform.LINKEDIN, Capability.COMMENTS):  ZernioProvider.factory,
    (Platform.LINKEDIN, Capability.DMS):       ZernioProvider1stDegree.factory,  # 1st-degree only
    (Platform.LINKEDIN, Capability.FOLLOW):    ZernioProvider.factory,
    (Platform.LINKEDIN, Capability.ANALYTICS): LinkedInPublicScraperProvider.factory,
    (Platform.LINKEDIN, Capability.SEARCH):    TavilyFirecrawlProvider.factory,

    # -------- Instagram --------
    (Platform.INSTAGRAM, Capability.POSTS):     ZernioProvider.factory,
    (Platform.INSTAGRAM, Capability.COMMENTS):  ZernioProvider.factory,
    (Platform.INSTAGRAM, Capability.DMS):       ZernioProvider.factory,
    (Platform.INSTAGRAM, Capability.FOLLOW):    ZernioProvider.factory,
    (Platform.INSTAGRAM, Capability.ANALYTICS): MetaGraphProvider.factory,        # Meta Graph API direct
    (Platform.INSTAGRAM, Capability.SEARCH):    TavilyFirecrawlProvider.factory,
}

COMING_SOON: set[Platform] = {
    Platform.FACEBOOK, Platform.TWITTER, Platform.TIKTOK, Platform.YOUTUBE,
    Platform.PINTEREST, Platform.THREADS, Platform.BLUESKY, Platform.REDDIT,
    Platform.SNAPCHAT, Platform.TELEGRAM, Platform.WHATSAPP, Platform.GOOGLE_BUSINESS,
}
```

## 4. Concrete mapping (v1)

| Platform  | posts     | comments  | dms                 | follow | analytics            | search             |
|-----------|-----------|-----------|---------------------|--------|----------------------|--------------------|
| LinkedIn  | Zernio    | Zernio    | Zernio (1st-degree) | Zernio | **LinkedIn scraper** (Firecrawl on public profile) | Tavily + Firecrawl |
| Instagram | Zernio    | Zernio    | Zernio              | Zernio | **Meta Graph API**   | Tavily + Firecrawl |

Rationale:
- LinkedIn analytics via Zernio is a paid endpoint — forbidden by ADR-006 default. We scrape public post-engagement via Firecrawl + derive private account stats from observed engagement deltas. For capabilities we cannot legally/technically scrape (e.g., impressions), we return `DegradedCapability` with a UI hint; agent skips those metrics.
- Instagram analytics via Meta Graph is free within quota once the user's IG Business account is linked. No Zernio call needed.
- LinkedIn DMs are 1st-degree only because the connection-request API is unavailable (see F-07 deeplink flow); the `ZernioProvider1stDegree` variant enforces this check before hitting Zernio.

## 5. Provider implementations

Each provider file lives under `adapters/providers/`:
- `zernio.py` — `ZernioProvider`, `ZernioProvider1stDegree`. Uses only free-included Zernio endpoints. Marked `cost_tier="vendor_free"`. Any call that would hit a paid endpoint raises `PaidEndpointForbidden` — never falls back silently.
- `meta_graph.py` — `MetaGraphProvider`. Direct Meta Graph API v21 for Instagram `/insights` and `/demographics`. `cost_tier="platform_free"`.
- `linkedin_public_scraper.py` — `LinkedInPublicScraperProvider`. Wraps Firecrawl. `cost_tier="our_compute"`. Respects the ToS notes in `05-research/linkedin-outreach-playbook-2026.md`.
- `tavily_firecrawl.py` — unified people/brand search via Tavily queries + Firecrawl enrich. `cost_tier="vendor_free"` (within free quota).

## 6. Fallback semantics

1. Primary provider returns a result → done.
2. Primary provider raises `TransientPlatformError` → Inngest retries.
3. Primary provider raises `PermanentPlatformError` or `CapabilityDegraded` → adapter inspects registry for a declared secondary **of the same `cost_tier` class or lower**; tries it; logs a `guardrail_events` row category=`policy` severity=`warn`. No fallback crosses into `vendor_paid`.
4. No secondary → raise `CapabilityMissing` to caller; agent pauses the relevant step.

## 7. Coming-soon adapters

Registry flag `coming_soon=true`. UI tiles disabled. `GET /api/adapters` returns entry with `coming_soon:true`. No backend code.

## 8. Rate-limit enforcement

Unchanged: `AdapterStateStore.check_and_increment(platform, account_id, action, n=1)` UPSERTs `platform_adapter_state.daily_counters`. Resets at UTC midnight.

## 9. Idempotency

Every mutating adapter method accepts `idempotency_key = run_id:node_id:attempt`. Adapter checks an LRU-bounded set in `platform_adapter_state.daily_counters.sent_keys` before calling the provider; provider forwards the key to Zernio/Meta as `X-Idempotency-Key` where supported.

## 10. Error taxonomy

```python
class AdapterError(Exception): ...
class CapabilityMissing(AdapterError): ...
class CapabilityDegraded(AdapterError): ...
class RateLimitExceeded(AdapterError): ...
class PlatformComingSoon(AdapterError): ...
class AuthExpired(AdapterError): ...
class TransientPlatformError(AdapterError): ...
class PermanentPlatformError(AdapterError): ...
class PaidEndpointForbidden(AdapterError): ...   # Zernio paid endpoint attempted
```

## 11. Cost tagging in `usage_events`

Each adapter call writes a `usage_events` row with `category` matching the provider (`zernio_call`, `meta_graph_call`, `scraper_call`, `tavily`, `firecrawl`) and `meta.cost_tier` set per `ProviderMeta`. Billing ops dashboards filter on this.

## 12. Testing

Each adapter has an E2E test per capability × provider combo:
- LinkedIn: post/comment/dm/follow via Zernio mock, analytics via scraper mock, search via Tavily/Firecrawl mock.
- Instagram: post/comment/dm/follow via Zernio mock, analytics via Meta Graph mock, search via Tavily/Firecrawl mock.
- Rate-limit / idempotency / auth-expired scenarios retained.
