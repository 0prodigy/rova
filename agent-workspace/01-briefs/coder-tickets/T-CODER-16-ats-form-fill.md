# T-CODER-16 — ats_form_fill

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P2
**Wave dependency:** T-CODER-01, T-CODER-02

## Why this is missing

End-to-end "apply for me" requires programmatically filling and submitting
ATS forms (Greenhouse, Lever, Workday all expose application forms).
Generic Playwright tools can click and type but don't know which field is
"first name" vs. "current employer" — the LLM has to figure that out per
page, slowly. A dedicated tool with field-mapping heuristics + per-ATS
templates is far more reliable. **Auto-submission must be HITL-gated**.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "ats_form_fill"
    description: str = "Open an ATS application URL and fill the form from a parsed resume; pause before submit."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    apply_url: str
    resume_file_path: str  # PDF to upload
    parsed_resume: dict     # output of resume_parse
    cover_letter_text: str | None = None
    custom_answers: dict | None = None  # {"why_company": "..."}
    submit: bool = False  # MUST default false; only true after explicit user OK
```

Returns:
```json
{
  "ats": "greenhouse|lever|workday|other",
  "filled_fields": ["first_name","email",...],
  "missing_fields": [{"label":"Visa status","selector":"#visa","reason":"unknown"}],
  "screenshot_path": "...",
  "submitted": false
}
```

## example_args / example_return

```json
{
  "example_args": {"apply_url":"https://boards.greenhouse.io/acme/jobs/123#apply","resume_file_path":"/sandbox/resume.pdf","parsed_resume":{"name":"Jane","email":"j@x.com"},"submit":false},
  "example_return": {"ats":"greenhouse","filled_fields":["first_name","last_name","email","resume"],"missing_fields":[{"label":"Are you authorized to work","selector":"#auth","reason":"sensitive"}],"screenshot_path":"/sandbox/artifacts/apply_preview.png","submitted":false}
}
```

## Implementation hints

- Library to use: existing Playwright. Build per-ATS field-mapping configs
  (Greenhouse, Lever, Workday) keyed by `data-qa` / label text. Always
  pause before clicking submit; emit a screenshot for `ask_user`.
- External API key needed: none.
- Sandbox notes: write the screenshot to `goal_artifacts/`. NEVER auto-submit
  if `submit=False`; require an explicit second tool call to submit.
- Test fixture: `tests/fixtures/ats_form_fill/greenhouse_apply.html`,
  `lever_apply.html` — assert fill, do not network-submit.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_ats_form_fill.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
