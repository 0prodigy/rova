# T-CODER-19 — ats_keyword_score

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P3
**Wave dependency:** T-CODER-01, T-CODER-02

## Why this is missing

`profile_match` (T-CODER-03) gives a holistic 0–100 score, but the
Jobright product also surfaces a "what would the actual ATS keyword filter
do" score. That is a different rule set: exact-string + stem matching of
required JD keywords against resume text, with a hard pass/fail threshold.
Useful but not on the happy path — P3.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "ats_keyword_score"
    description: str = "Compute ATS keyword-match score between a resume and a JD using stemmed exact match."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    resume_text: str
    jd_text: str
    must_have_keywords: list[str] | None = None
    nice_to_have_keywords: list[str] | None = None
```

Returns:
```json
{
  "score": 0,
  "must_have_hits": ["..."],
  "must_have_misses": ["..."],
  "nice_to_have_hits": ["..."],
  "would_pass_filter": true,
  "suggestions": ["Add 'Kubernetes' to skills section"]
}
```

## example_args / example_return

```json
{
  "example_args": {"resume_text":"...","jd_text":"...","must_have_keywords":["python","postgres"]},
  "example_return": {"score":85,"must_have_hits":["python","postgres"],"must_have_misses":[],"nice_to_have_hits":["docker"],"would_pass_filter":true,"suggestions":[]}
}
```

## Implementation hints

- Library to use: `nltk` PorterStemmer + simple regex; no LLM call
  required (deterministic).
- External API key needed: none.
- Sandbox notes: pip add `nltk`. Bundle stopword list to avoid runtime
  download.
- Test fixture: `tests/fixtures/ats_keyword_score/cases.json`.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_ats_keyword_score.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
