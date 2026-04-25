# T-CODER-07 — indeed_search

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P2
**Wave dependency:** none

## Why this is missing

Indeed has the broadest non-tech coverage (retail, ops, logistics) that
Greenhouse/Lever miss. There is no free public API; the official Indeed
Publisher API is deprecated. Need a Playwright-driven scraper that
respects robots, rate-limits, and parses the search-results JSON-LD.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "indeed_search"
    description: str = "Search Indeed for jobs by keyword/location and return structured results."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    keyword: str
    location: str | None = None
    remote_only: bool = False
    posted_within_days: int | None = 7
    limit: int = 25
```

Returns:
```json
{
  "results": [
    {"id": "...", "title": "...", "company": "...",
     "location": "...", "url": "...", "snippet": "...",
     "posted_at": "..."}
  ]
}
```

## example_args / example_return

```json
{
  "example_args": {"keyword": "warehouse manager", "location": "Phoenix, AZ", "limit": 10},
  "example_return": {
    "results": [{"id": "ind_xyz", "title": "Warehouse Manager",
                 "company": "Acme Logistics", "location": "Phoenix, AZ",
                 "url": "https://www.indeed.com/viewjob?jk=xyz",
                 "snippet": "5+ years...", "posted_at": "2026-04-22"}]
  }
}
```

## Implementation hints

- Library to use: existing Playwright stack from B3. Parse JSON-LD blocks
  embedded in `/jobs?q=...` results. Use a residential proxy if Cloudflare
  challenges fire (via `PROXY_URL` env).
- External API key needed: optional `PROXY_URL` for residential routing.
- Sandbox notes: egress allow-list `www.indeed.com`. Throttle to ≤1 req/sec
  per user_id; cache page HTML for 1h.
- Test fixture: `tests/fixtures/indeed_search/results.html` (recorded SERP).

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_indeed_search.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
