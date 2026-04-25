# T-CODER-08 — linkedin_jobs_search

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P2
**Wave dependency:** none

## Why this is missing

LinkedIn Jobs is the highest-signal source for tech postings but is fully
auth-walled with strong anti-bot measures. We need a session-aware
Playwright wrapper that uses the user's own LinkedIn cookies (BYO auth) to
fetch the public Jobs search SERP. Generic `web_fetch` returns the
unauthenticated stub.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "linkedin_jobs_search"
    description: str = "Search LinkedIn Jobs (BYO cookie) and return structured results."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    keyword: str
    location: str | None = None
    remote: bool = False
    seniority: list[str] | None = None  # ["mid","senior"]
    limit: int = 25
```

Returns:
```json
{
  "results": [
    {"id": "...", "title": "...", "company": "...",
     "location": "...", "url": "...", "easy_apply": true,
     "posted_at": "..."}
  ],
  "auth_status": "ok|expired|missing"
}
```

## example_args / example_return

```json
{
  "example_args": {"keyword": "staff engineer", "location": "United States", "remote": true},
  "example_return": {
    "results": [{"id": "li_111", "title": "Staff Engineer",
                 "company": "Datadog", "location": "Remote",
                 "url": "https://www.linkedin.com/jobs/view/111",
                 "easy_apply": true, "posted_at": "2026-04-23"}],
    "auth_status": "ok"
  }
}
```

## Implementation hints

- Library to use: existing Playwright. Load `li_at` cookie from
  `secrets.linkedin_cookie` (per-user) at session start. If cookie is
  missing/expired, return `auth_status` and let the agent escalate via
  `ask_user`.
- External API key needed: per-user `li_at` cookie stored in secrets vault.
- Sandbox notes: egress allow-list `www.linkedin.com`. Heavy rate-limit
  (≤30 reqs/hour/user); cache results for 6h. Persist any auth challenge
  screenshot to `goal_artifacts` for HITL handling.
- Test fixture: `tests/fixtures/linkedin_jobs_search/serp.html` and
  `cookie_expired.html`.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_linkedin_jobs_search.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
