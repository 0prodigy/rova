# T-CODER-02 — jd_parse

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P1
**Wave dependency:** none

## Why this is missing

The Chrome-extension flow and every job-matcher path needs a job description
URL → structured JD object (title, company, location, salary, skills,
seniority, must-haves). `web_fetch` returns raw HTML; the executor LLM can
extract fields but inconsistently and at full-page-token cost. A dedicated
tool gives stable JSON, lets us cache by URL, and is the canonical input to
`profile_match` (T-CODER-03).

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "jd_parse"
    description: str = "Fetch a job posting URL and return structured JD fields."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    url: str  # full job posting URL
    raw_html: str | None = None  # optional pre-fetched HTML (Chrome ext path)
```

Returns:
```json
{
  "url": "...",
  "title": "...",
  "company": "...",
  "location": "...",
  "remote": "remote|hybrid|onsite",
  "salary_min": 150000,
  "salary_max": 200000,
  "seniority": "senior",
  "skills_required": ["..."],
  "skills_preferred": ["..."],
  "responsibilities": ["..."],
  "raw_text": "...",
  "ats": "greenhouse|lever|workday|other|null",
  "external_id": "<board-specific id, if known>"
}
```

## example_args / example_return

```json
{
  "example_args": { "url": "https://boards.greenhouse.io/acme/jobs/12345" },
  "example_return": {
    "url": "https://boards.greenhouse.io/acme/jobs/12345",
    "title": "Senior Backend Engineer",
    "company": "Acme",
    "location": "San Francisco, CA",
    "remote": "hybrid",
    "salary_min": 180000, "salary_max": 240000,
    "seniority": "senior",
    "skills_required": ["python", "postgres"],
    "skills_preferred": ["kafka"],
    "ats": "greenhouse",
    "external_id": "12345"
  }
}
```

## Implementation hints

- Library to use: `httpx` (already used by web_fetch) + `selectolax` or
  `beautifulsoup4` for HTML parsing. Use board-specific selectors for the
  big ATS hosts (Greenhouse, Lever, Workday) and fall back to readability +
  small LLM extraction for unknown hosts.
- External API key needed: none. Greenhouse/Lever publish JSON variants of
  their public boards (e.g. `boards-api.greenhouse.io/v1/boards/<co>/jobs/<id>`)
  — prefer those.
- Sandbox notes: needs egress allow-list entries for `boards.greenhouse.io`,
  `api.lever.co`, plus generic egress already allowed by web_fetch.
- Test fixture: `tests/fixtures/jd_parse/greenhouse.html`,
  `tests/fixtures/jd_parse/lever.html`, expected JSON in `expected.json`.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_jd_parse.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
