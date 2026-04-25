# T-CODER-04 — greenhouse_search

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P1
**Wave dependency:** none

## Why this is missing

Greenhouse hosts ~30% of mid-market tech postings and exposes a fully
documented public JSON board API (`boards-api.greenhouse.io/v1/boards/...`).
This is the cheapest, most reliable crawler we can ship and is enough to
populate the daily digest end-to-end while other crawlers lag. `web_fetch`
plus LLM extraction would work but burns tokens and is brittle vs. just
hitting JSON.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "greenhouse_search"
    description: str = "Query a Greenhouse company board for jobs matching keywords/location."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    company_slug: str | None = None  # if known: e.g. "stripe"
    keyword: str | None = None
    location: str | None = None
    limit: int = 25
```

Returns:
```json
{
  "results": [
    {"id": "12345", "title": "...", "company": "...",
     "location": "...", "url": "...", "updated_at": "...",
     "departments": ["..."]}
  ],
  "next_page_token": null
}
```

## example_args / example_return

```json
{
  "example_args": { "company_slug": "stripe", "keyword": "backend", "limit": 10 },
  "example_return": {
    "results": [{"id": "678", "title": "Backend Engineer",
                 "company": "Stripe", "location": "Remote (US)",
                 "url": "https://boards.greenhouse.io/stripe/jobs/678",
                 "departments": ["Engineering"]}],
    "next_page_token": null
  }
}
```

## Implementation hints

- Library to use: `httpx`. Endpoint: `GET https://boards-api.greenhouse.io/v1/boards/<slug>/jobs?content=true`.
  For multi-company search without a slug, maintain a static `companies.yaml`
  in `rova_agent/tools/jobs/data/greenhouse_companies.yaml` (top 200) and
  fan out, dedupe, paginate.
- External API key needed: none — public API.
- Sandbox notes: egress allow-list `boards-api.greenhouse.io`. No new pip deps.
- Test fixture: `tests/fixtures/greenhouse_search/board.json` (recorded
  response), `companies.yaml` with 3 entries.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_greenhouse_search.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
