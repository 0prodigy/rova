# T-CODER-12 — wellfound_search

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P3
**Wave dependency:** none

## Why this is missing

Wellfound (formerly AngelList Talent) is the dominant startup jobs board.
Auth-walled SERP with GraphQL backend. Lower priority than auth-walled
LinkedIn because audience is narrower.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "wellfound_search"
    description: str = "Search Wellfound (AngelList Talent) for startup jobs."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    keyword: str | None = None
    location: str | None = None
    remote_only: bool = False
    stage: list[str] | None = None  # ["seed","series-a"]
    limit: int = 25
```

Returns:
```json
{ "results": [...], "auth_status": "ok|expired|missing" }
```

## example_args / example_return

```json
{
  "example_args": {"keyword":"founding engineer","remote_only":true},
  "example_return": {"results":[{"id":"wf_1","title":"Founding Engineer","company":"Acme","location":"Remote","url":"https://wellfound.com/jobs/wf_1","equity":"0.1-0.5%"}],"auth_status":"ok"}
}
```

## Implementation hints

- Library to use: Playwright with BYO `wellfound_session` cookie pattern
  identical to T-CODER-08.
- External API key needed: per-user Wellfound session cookie.
- Sandbox notes: egress allow-list `wellfound.com`.
- Test fixture: `tests/fixtures/wellfound_search/serp.html`.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_wellfound_search.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
