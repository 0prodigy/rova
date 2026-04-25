# T-CODER-09 — workday_search

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P2
**Wave dependency:** none

## Why this is missing

Workday hosts most enterprise/Fortune-500 careers sites. Each tenant has a
slightly different URL pattern (`<co>.wd1.myworkdayjobs.com/...`) and
exposes a JSON `/jobs` endpoint per tenant that returns raw JSON. No auth
needed, but selectors and tenant slugs vary. Without this, we lose the
entire enterprise segment.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "workday_search"
    description: str = "Query a Workday tenant for jobs by keyword/location."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    tenant_url: str  # e.g. "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite"
    keyword: str | None = None
    location: str | None = None
    limit: int = 25
```

Returns:
```json
{
  "results": [
    {"id": "...", "title": "...", "company": "...",
     "location": "...", "url": "...", "posted_at": "..."}
  ]
}
```

## example_args / example_return

```json
{
  "example_args": {"tenant_url": "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite", "keyword": "ml"},
  "example_return": {
    "results": [{"id": "JR123", "title": "Senior ML Engineer",
                 "company": "NVIDIA", "location": "Santa Clara",
                 "url": "https://nvidia.wd5.myworkdayjobs.com/.../JR123",
                 "posted_at": "2026-04-22"}]
  }
}
```

## Implementation hints

- Library to use: `httpx`. POST to `<tenant_url>/jobs` with payload
  `{"appliedFacets":{},"limit":20,"offset":0,"searchText":"<kw>"}` —
  returns JSON. Bundle a `workday_tenants.yaml` registry of common tenants.
- External API key needed: none.
- Sandbox notes: egress allow-list pattern `*.myworkdayjobs.com`.
- Test fixture: `tests/fixtures/workday_search/tenant_response.json`.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_workday_search.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
