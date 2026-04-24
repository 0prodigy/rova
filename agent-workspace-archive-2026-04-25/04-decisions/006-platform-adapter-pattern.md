# ADR 006 — Platform Adapter Pattern: Capability-Flag Provider Registry

## Context
Zernio's paid engagement/analytics APIs are expensive. Per the 2026-04-18 decision update we keep Zernio **only for account connection + posting** (and basic DM where no cheaper alternative exists). Everything else — analytics, advanced search, scraping — must come from free / OSS / direct-platform-API providers. Different platforms need different provider mixes per capability.

## Decision
An adapter base class defines **capability flags** per (platform, capability) pair. Each capability is served by exactly one **provider** selected at runtime from a registry. Providers are interchangeable behind the capability interface.

### Capability surface (closed set)
```python
class Capability(str, Enum):
    POSTS     = "posts"        # create/list/delete posts
    COMMENTS  = "comments"     # create + reply + like comments
    DMS       = "dms"          # send/read direct messages
    FOLLOW    = "follow"       # follow/unfollow users
    ANALYTICS = "analytics"    # post + account analytics
    SEARCH    = "search"       # people / brand / post discovery
```

### Provider types
- `ZernioProvider` — wraps Zernio REST v1. Cost-tagged `cost_tier="vendor_free"` (we use only Zernio's free-included endpoints) or `cost_tier="vendor_paid"` (forbidden without a new ADR).
- `MetaGraphProvider` — direct Meta Graph API v21 (Instagram insights, Facebook pages). Free within platform quota.
- `LinkedInScraperProvider` — public-profile scraper built on Firecrawl for LinkedIn analytics + search. Respects robots/ToS caveats documented in the LinkedIn outreach playbook.
- `ATProtoProvider`, `TwitterV2Provider`, etc. — future.
- `CustomBuildProvider` — any provider we write for a specific capability.

### Registry (runtime)
```python
# provider registry keyed by (platform, capability) -> Provider instance factory
PROVIDER_REGISTRY: dict[tuple[Platform, Capability], ProviderFactory] = {
    (Platform.LINKEDIN, Capability.POSTS):     zernio_factory,
    (Platform.LINKEDIN, Capability.COMMENTS):  zernio_factory,
    (Platform.LINKEDIN, Capability.DMS):       zernio_1st_degree_factory,
    (Platform.LINKEDIN, Capability.FOLLOW):    zernio_factory,
    (Platform.LINKEDIN, Capability.ANALYTICS): linkedin_scraper_factory,   # never Zernio paid
    (Platform.LINKEDIN, Capability.SEARCH):    tavily_firecrawl_factory,

    (Platform.INSTAGRAM, Capability.POSTS):     zernio_factory,
    (Platform.INSTAGRAM, Capability.COMMENTS):  zernio_factory,
    (Platform.INSTAGRAM, Capability.DMS):       zernio_factory,
    (Platform.INSTAGRAM, Capability.FOLLOW):    zernio_factory,
    (Platform.INSTAGRAM, Capability.ANALYTICS): meta_graph_factory,         # Meta direct
    (Platform.INSTAGRAM, Capability.SEARCH):    tavily_firecrawl_factory,
}
```

The `PlatformAdapter` base class resolves each capability call through this registry. Unresolved (platform, capability) pairs raise `CapabilityMissing`, and UI tiles render the capability as "Coming soon" rather than silently failing.

### Concrete mapping (v1)
| Platform  | posts  | comments | dms                   | follow | analytics         | search           |
|-----------|--------|----------|------------------------|--------|-------------------|------------------|
| LinkedIn  | Zernio | Zernio   | Zernio (1st-degree)    | Zernio | **Custom scraper** (Firecrawl + public profile) | Tavily + Firecrawl |
| Instagram | Zernio | Zernio   | Zernio                 | Zernio | **Meta Graph API direct** | Tavily + Firecrawl |

All 12 other platforms in the UI register as `coming_soon=True` with no providers, preserving disabled-state behaviour.

## Fallback semantics
- **No silent fallback to a paid Zernio endpoint.** If the primary provider fails with a recoverable error, we retry same provider (Inngest). If it fails permanently and a secondary free provider is registered, we try the secondary and log a `guardrail_events` row category=`policy` severity=`warn`. If neither works, we raise `CapabilityDegraded` and pause the step for user action.
- A new provider mapping that routes to a `cost_tier="vendor_paid"` Zernio endpoint requires its own ADR with cost modelling. Default answer: find OSS or build it.

## Cost tagging
Every provider declares `cost_tier` in `{"vendor_free", "vendor_paid", "our_compute", "platform_free"}`. `usage_events.meta.cost_tier` records which tier served each call. Billing ops can audit.

## Consequences
- New platform/capability combos added by writing one provider + registry entry — no changes to agents or tools.
- `GET /api/adapters` surfaces the capability matrix to the UI so tiles reflect live reality.
- Rate limits live per-provider in `platform_adapter_state`; the adapter wrapper sums them correctly across providers on the same platform.

## Alternatives rejected
- **Single-provider-per-platform (Zernio only).** Violates the 2026-04-18 decision (Zernio paid endpoints banned by default).
- **Capability dispatch at the agent level.** Leaks provider details into agents; agents should see platform capabilities, not provider names.

## Refs
- Decision update: `agent-workspace/04-decisions/000-decision-updates-2026-04-18.md` §2
- `agent-workspace/00-plan/16-adapters.md`
- `agent-workspace/05-research/zernio-sdk-ground-truth.md`
- `agent-workspace/05-research/linkedin-outreach-playbook-2026.md`
