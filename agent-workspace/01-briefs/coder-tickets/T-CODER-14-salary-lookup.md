# T-CODER-14 — salary_lookup

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P2
**Wave dependency:** none

## Why this is missing

Compensation data is the #2 user-stated value of Jobright after matching.
Levels.fyi, BLS, and Glassdoor each have non-overlapping coverage. A
single tool that takes role+company+location and returns a blended range
is far more useful than asking the LLM to estimate.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "salary_lookup"
    description: str = "Return a salary range for a role/company/location from public comp sources."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    title: str
    location: str | None = None
    company: str | None = None
    seniority: str | None = None  # "junior|mid|senior|staff|principal"
    yoe: int | None = None
```

Returns:
```json
{
  "currency": "USD",
  "base_min": 150000, "base_median": 185000, "base_max": 220000,
  "total_min": 180000, "total_median": 240000, "total_max": 300000,
  "sample_size": 412,
  "sources": ["levels.fyi","bls"]
}
```

## example_args / example_return

```json
{
  "example_args": {"title":"Senior Software Engineer","location":"San Francisco, CA","company":"Stripe"},
  "example_return": {"currency":"USD","base_min":190000,"base_median":230000,"base_max":270000,"total_min":280000,"total_median":360000,"total_max":480000,"sample_size":89,"sources":["levels.fyi"]}
}
```

## Implementation hints

- Library to use: `httpx`. Levels.fyi exposes `/track/...` JSON; BLS has a
  free public API (`api.bls.gov/publicAPI/v2/`). Glassdoor scrape is the
  fallback. Blend with a weighted median.
- External API key needed: optional `BLS_API_KEY` (free signup) for higher
  quotas.
- Sandbox notes: egress allow-list `www.levels.fyi`, `api.bls.gov`,
  `www.glassdoor.com`.
- Test fixture: `tests/fixtures/salary_lookup/levels_response.json`,
  `bls_response.json`.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_salary_lookup.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
