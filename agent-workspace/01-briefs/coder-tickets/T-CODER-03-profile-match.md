# T-CODER-03 — profile_match

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P1
**Wave dependency:** T-CODER-01, T-CODER-02

## Why this is missing

The Jobright value prop is "match score + missing skills + matched skills"
between a resume and a JD. An LLM "score this 0-100" prompt is unstable
across calls (variance >15 points). We need a deterministic embedding +
keyword overlap scorer that returns the same score for the same inputs.
The matcher feeds the daily digest (T-CODER-09) and the dashboard.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "profile_match"
    description: str = "Score a parsed resume against a parsed JD; return score and skill gaps."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    resume: dict  # output of resume_parse
    jd: dict       # output of jd_parse
    weights: dict | None = None  # override default skill/seniority/location weights
```

Returns:
```json
{
  "score": 0,
  "matched_skills": ["..."],
  "missing_skills": ["..."],
  "seniority_fit": "match|stretch|reach",
  "location_fit": "match|partial|mismatch",
  "rationale": "<one paragraph>"
}
```

## example_args / example_return

```json
{
  "example_args": {
    "resume": {"skills": ["python", "postgres", "react"], "work": [{"title": "Senior SWE"}]},
    "jd": {"skills_required": ["python", "kafka"], "skills_preferred": ["postgres"], "seniority": "senior"}
  },
  "example_return": {
    "score": 72,
    "matched_skills": ["python", "postgres"],
    "missing_skills": ["kafka"],
    "seniority_fit": "match",
    "location_fit": "match",
    "rationale": "Strong skill overlap; missing kafka is a key required skill."
  }
}
```

## Implementation hints

- Library to use: reuse the LangChain embeddings + pgvector setup landed in
  Wave B4 (memory tools). Compute cosine similarity between resume.skills
  and jd.skills_required + skills_preferred; combine with set-overlap and
  seniority/location heuristics into a 0–100 score.
- External API key needed: none beyond LiteLLM (embeddings).
- Sandbox notes: no new pip deps. Reuses existing pgvector dependency.
- Test fixture: `tests/fixtures/profile_match/cases.json` — 5 hand-labeled
  resume/JD pairs with expected score bands (±10).

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_profile_match.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
