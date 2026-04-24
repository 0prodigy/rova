# Brief 21 — Platform Adapter Layer (Capability-Flag Provider Registry)

## Model + thinking level
Sonnet.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/16-adapters.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/006-platform-adapter-pattern.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/000-decision-updates-2026-04-18.md` §2
- `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/zernio-sdk-ground-truth.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/linkedin-outreach-playbook-2026.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/agno-production-patterns-2026.md` (context only)
- `/Users/prodigy/prodigy/social-agent/tmp/zernio-node/src/generated/sdk.gen.ts` + `types.gen.ts` (grep)

## OSS inspiration
- `zernio-dev/latewiz` — per-user API key resolution.
- Firecrawl Python SDK examples — LinkedIn public-profile scraping patterns.
- Meta Graph API v21 Python samples — Instagram insights endpoints.

## Scope
1. `rova_agent/adapters/base.py` — `Capability` enum `{posts, comments, dms, follow, analytics, search}`; `ProviderMeta` (name, cost_tier); `AdapterMeta` (capabilities dict keyed by Capability → ProviderMeta); `PlatformAdapter` ABC with a uniform method surface that dispatches through the provider registry. Typed errors including `PaidEndpointForbidden`, `CapabilityMissing`, `CapabilityDegraded`.
2. `rova_agent/adapters/providers/` — one file per provider:
   - `zernio.py` — `ZernioProvider` using **only free-included** Zernio endpoints; any attempt to hit a paid endpoint raises `PaidEndpointForbidden`. Variant `ZernioProvider1stDegree` enforces LinkedIn 1st-degree DM check.
   - `meta_graph.py` — `MetaGraphProvider` (Instagram `/insights` + `/demographics` direct).
   - `linkedin_public_scraper.py` — `LinkedInPublicScraperProvider` wrapping Firecrawl, with ToS-compliant posture per the playbook.
   - `tavily_firecrawl.py` — `TavilyFirecrawlProvider` for SEARCH.
3. `rova_agent/adapters/providers/registry.py` — `PROVIDER_REGISTRY` dict mapping `(Platform, Capability) → ProviderFactory` exactly as in `16-adapters.md` §3. `COMING_SOON` set. `get_adapter(platform, **kw)`, `get_provider(platform, capability)`.
4. `rova_agent/adapters/linkedin.py` — LinkedIn adapter maps methods to the registry: `create_post`, `comment`, `like`, `follow`, `send_dm` → Zernio; `post_analytics`, `account_analytics` → LinkedIn scraper; `search_people` → Tavily+Firecrawl. Deeplink connect-note builder stays.
5. `rova_agent/adapters/instagram.py` — analytics → Meta Graph; everything else → Zernio.
6. `rova_agent/adapters/state_store.py` — rate-limit counters in `platform_adapter_state`.
7. `rova_agent/zernio_client.py` — thin async httpx client mirroring only free-included endpoints. Attempting a banned endpoint raises `PaidEndpointForbidden`.
8. Wire `GET /adapters/capabilities` to return the full matrix (14 platforms, capabilities, provider names, cost_tiers, rate_limits) for UI tiles.
9. Unit tests (`respx`) for every (platform, capability, provider) combo.
10. Integration test (env-guarded): one post + one DM via Zernio sandbox; one Firecrawl scrape; one Instagram insights call via Meta Graph.

## Out of scope
- Tool wrappers (brief 22).
- Any of the 12 coming-soon adapters.
- LinkedIn analytics scraper production hardening beyond happy path (feasibility research punt).

## Files to create/modify
- NEW `rova-agent/src/rova_agent/zernio_client.py`
- NEW `rova-agent/src/rova_agent/adapters/__init__.py`
- NEW `rova-agent/src/rova_agent/adapters/base.py`
- NEW `rova-agent/src/rova_agent/adapters/linkedin.py`
- NEW `rova-agent/src/rova_agent/adapters/instagram.py`
- NEW `rova-agent/src/rova_agent/adapters/state_store.py`
- NEW `rova-agent/src/rova_agent/adapters/providers/__init__.py`
- NEW `rova-agent/src/rova_agent/adapters/providers/registry.py`
- NEW `rova-agent/src/rova_agent/adapters/providers/zernio.py`
- NEW `rova-agent/src/rova_agent/adapters/providers/meta_graph.py`
- NEW `rova-agent/src/rova_agent/adapters/providers/linkedin_public_scraper.py`
- NEW `rova-agent/src/rova_agent/adapters/providers/tavily_firecrawl.py`
- MOD `rova-agent/src/rova_agent/routes/adapters.py`
- NEW `rova-agent/tests/adapters/test_linkedin.py`
- NEW `rova-agent/tests/adapters/test_instagram.py`
- NEW `rova-agent/tests/adapters/test_rate_limit.py`
- NEW `rova-agent/tests/adapters/test_registry.py`
- NEW `rova-agent/tests/adapters/test_paid_endpoint_forbidden.py`

## Contract
- Rate-limit counters reset at UTC midnight via UPSERT.
- Idempotency: repeating a key returns a cached ref without re-calling the provider.
- `AuthExpired` sets `social_accounts.insights_status='needs_reconnect'`.
- Every adapter call emits OTel span `rova.adapter.<platform>.<capability>.<op>` and writes a `usage_events` row with `category` matching the provider and `meta.cost_tier` from `ProviderMeta`.
- Attempting a Zernio paid endpoint raises `PaidEndpointForbidden` and writes a `guardrail_events` row category=`policy` severity=`block`.

## Definition of done
- [ ] Mocked-http happy path for every (platform, capability, provider) combo.
- [ ] LinkedIn analytics routes through scraper, not Zernio (asserted).
- [ ] Instagram analytics routes through Meta Graph, not Zernio (asserted).
- [ ] Rate-limit: 51st DM same day → `RateLimitExceeded`.
- [ ] Idempotency: duplicate key → one upstream call.
- [ ] `PaidEndpointForbidden` on banned Zernio endpoints.
- [ ] `/adapters/capabilities` returns 14 entries (2 live + provider mapping, 12 coming-soon).
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/21-platform-adapter-layer/log.md`
