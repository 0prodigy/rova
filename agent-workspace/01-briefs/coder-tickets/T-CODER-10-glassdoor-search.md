# T-CODER-10 — glassdoor_search

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P3
**Wave dependency:** none

## Why this is missing

Glassdoor is mostly redundant with Indeed (same parent) for jobs but is
the primary source for company sentiment + salary data (covered in
T-CODER-13/14). Listing this as a separate crawler so we can dedupe
results against indeed_search instead of double-counting.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "glassdoor_search"
    description: str = "Search Glassdoor for jobs by keyword/location."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    keyword: str
    location: str | None = None
    limit: int = 25
```

Returns:
```json
{ "results": [{"id":"...","title":"...","company":"...","location":"...","url":"..."}] }
```

## example_args / example_return

```json
{
  "example_args": {"keyword": "data scientist", "location": "NYC", "limit": 5},
  "example_return": {"results": [{"id":"gd_1","title":"DS","company":"Bloomberg","location":"NYC","url":"https://glassdoor.com/job/1"}]}
}
```

## Implementation hints

- Library to use: Playwright (anti-bot). Cloudflare challenges fire often;
  reuse infra from T-CODER-07.
- External API key needed: optional `PROXY_URL`.
- Sandbox notes: egress allow-list `www.glassdoor.com`. Heavy throttling.
- Test fixture: `tests/fixtures/glassdoor_search/results.html`.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_glassdoor_search.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
