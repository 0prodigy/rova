# T-CODER-11 — builtin_search

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P3
**Wave dependency:** none

## Why this is missing

Built In is a city-curated tech jobs board (NYC, SF, LA, Chicago, Boston,
etc.). High signal for tech-only seekers in those metros and smaller scale
than LinkedIn — easy to scrape. Niche enough to ship after the P1/P2
crawlers exist.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "builtin_search"
    description: str = "Search Built In city boards for tech jobs."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    keyword: str | None = None
    city: str | None = None  # "nyc"|"sf"|"la"|"chicago"|"boston"|"national"
    remote_only: bool = False
    limit: int = 25
```

Returns:
```json
{ "results": [{"id":"...","title":"...","company":"...","location":"...","url":"...","posted_at":"..."}] }
```

## example_args / example_return

```json
{
  "example_args": {"keyword":"frontend","city":"nyc","limit":10},
  "example_return": {"results":[{"id":"bi_1","title":"Frontend Eng","company":"Datadog","location":"New York","url":"https://www.builtinnyc.com/job/bi_1","posted_at":"2026-04-22"}]}
}
```

## Implementation hints

- Library to use: `httpx` + `selectolax`. Built In has predictable URL
  shapes and emits JSON-LD per posting.
- External API key needed: none.
- Sandbox notes: egress allow-list `www.builtin.com`, `www.builtinnyc.com`,
  etc.
- Test fixture: `tests/fixtures/builtin_search/results.html`.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_builtin_search.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
