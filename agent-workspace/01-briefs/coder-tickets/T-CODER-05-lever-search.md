# T-CODER-05 — lever_search

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P1
**Wave dependency:** none

## Why this is missing

Lever is the second most-used ATS in the segment Jobright targets. Like
Greenhouse, it has a free public JSON endpoint
(`api.lever.co/v0/postings/<co>?mode=json`). Pairing Greenhouse + Lever
covers a meaningful slice of postings without scraping or paid APIs and
makes the digest non-empty for most users immediately.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "lever_search"
    description: str = "Query a Lever company board for jobs matching keywords/team/location."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    company_slug: str | None = None  # e.g. "netflix"
    keyword: str | None = None
    location: str | None = None
    team: str | None = None
    limit: int = 25
```

Returns:
```json
{
  "results": [
    {"id": "...", "title": "...", "company": "...",
     "location": "...", "team": "...", "commitment": "...",
     "url": "...", "created_at": "..."}
  ]
}
```

## example_args / example_return

```json
{
  "example_args": { "company_slug": "netflix", "keyword": "ml", "limit": 5 },
  "example_return": {
    "results": [{"id": "abc-123", "title": "ML Engineer",
                 "company": "Netflix", "location": "Los Gatos, CA",
                 "team": "Studio Tech", "commitment": "Full-time",
                 "url": "https://jobs.lever.co/netflix/abc-123"}]
  }
}
```

## Implementation hints

- Library to use: `httpx`. Endpoint: `GET https://api.lever.co/v0/postings/<slug>?mode=json`.
- External API key needed: none.
- Sandbox notes: egress allow-list `api.lever.co`. Bundle a
  `lever_companies.yaml` similar to T-CODER-04.
- Test fixture: `tests/fixtures/lever_search/board.json`.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_lever_search.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
