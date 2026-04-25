# T-CODER-13 — company_research

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P2
**Wave dependency:** none

## Why this is missing

Given a company name, the agent needs a one-call summary: about, funding,
recent news, headcount, glassdoor sentiment. Sequential `web_search` +
`web_fetch` work but cost 6–10 LLM turns and produce inconsistent
structure. A dedicated aggregator tool returns a stable schema and caches
per company for 24h.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "company_research"
    description: str = "Aggregate public info about a company: about, funding, news, sentiment."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    company_name: str
    domain: str | None = None
    sources: list[str] | None = None  # ["about","funding","news","glassdoor"]
```

Returns:
```json
{
  "company_name": "...",
  "domain": "...",
  "about": "...",
  "headcount_range": "201-500",
  "founded_year": 2014,
  "funding": [{"round":"Series B","date":"2024-09","amount_usd":50000000,"investors":["..."]}],
  "recent_news": [{"title":"...","url":"...","date":"..."}],
  "glassdoor_rating": 4.1,
  "sources": ["..."]
}
```

## example_args / example_return

```json
{
  "example_args": {"company_name":"Stripe"},
  "example_return": {"company_name":"Stripe","domain":"stripe.com","about":"Online payments...","headcount_range":"5000+","founded_year":2010,"funding":[],"recent_news":[],"glassdoor_rating":4.3,"sources":["https://stripe.com/about"]}
}
```

## Implementation hints

- Library to use: orchestrator that calls existing `web_search` + `web_fetch`
  internally, then runs a small LLM extraction. Pull funding from
  Crunchbase basic JSON-LD when available, otherwise from news.
- External API key needed: none for v1 (public web). Optional
  `CRUNCHBASE_API_KEY` if user supplies.
- Sandbox notes: pure aggregator over already-allowed egress. Cache
  results in `memory_*` keyed by `company:<slug>` for 24h.
- Test fixture: `tests/fixtures/company_research/stripe_pages/*.html`,
  expected aggregated JSON.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_company_research.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
