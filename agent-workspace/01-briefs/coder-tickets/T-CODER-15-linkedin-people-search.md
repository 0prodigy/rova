# T-CODER-15 — linkedin_people_search

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P2
**Wave dependency:** T-CODER-08

## Why this is missing

"Find a 2nd-degree connection at <company>" is core to Jobright's referral
flow. The LinkedIn People search SERP is auth-walled and uses different
selectors than Jobs. Reuses the BYO-cookie session from T-CODER-08 but is
a separate tool because the schema and rate-limit profile differ.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "linkedin_people_search"
    description: str = "Find LinkedIn profiles at a company filtered by degree/role (BYO cookie)."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    company: str
    title_keywords: list[str] | None = None
    degree: list[int] | None = None  # [1,2]
    location: str | None = None
    limit: int = 25
```

Returns:
```json
{
  "results": [
    {"name":"...","headline":"...","profile_url":"...","degree":2,
     "current_company":"...","current_title":"...","mutual_connections": 4}
  ],
  "auth_status": "ok|expired|missing"
}
```

## example_args / example_return

```json
{
  "example_args": {"company":"Stripe","title_keywords":["recruiter"],"degree":[1,2]},
  "example_return": {"results":[{"name":"Alex Chen","headline":"Recruiter @ Stripe","profile_url":"https://linkedin.com/in/alexchen","degree":2,"current_company":"Stripe","current_title":"Tech Recruiter","mutual_connections":3}],"auth_status":"ok"}
}
```

## Implementation hints

- Library to use: Playwright; reuse session helper from T-CODER-08.
- External API key needed: per-user `li_at` cookie.
- Sandbox notes: egress allow-list `www.linkedin.com`. Throttle ≤20
  reqs/hour; LinkedIn aggressively flags people-search.
- Test fixture: `tests/fixtures/linkedin_people_search/serp.html`.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_linkedin_people_search.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
