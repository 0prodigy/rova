# T-CODER-18 — resume_pdf_render

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P3
**Wave dependency:** T-CODER-01

## Why this is missing

After tailoring a resume, the user wants a downloadable PDF. The agent
can generate Markdown or HTML easily, but rendering to ATS-friendly PDF
(text-selectable, single-column, embedded fonts) is nontrivial and
deserves a dedicated tool. Same renderer also serves cover letters, so
no separate ticket needed for that.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "resume_pdf_render"
    description: str = "Render a resume or cover letter (Markdown/structured) to ATS-safe PDF."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    kind: str  # "resume" | "cover_letter"
    content_markdown: str | None = None  # OR structured payload below
    structured: dict | None = None  # parsed_resume schema (T-CODER-01)
    template: str = "ats_clean"  # "ats_clean" | "two_col_modern"
    out_path: str  # absolute path under goal sandbox
```

Returns:
```json
{ "out_path": "...", "page_count": 2, "size_bytes": 124093 }
```

## example_args / example_return

```json
{
  "example_args": {"kind":"resume","structured":{"name":"Jane","skills":["python"],"work":[]},"template":"ats_clean","out_path":"/sandbox/goals/x/out/resume.pdf"},
  "example_return": {"out_path":"/sandbox/goals/x/out/resume.pdf","page_count":1,"size_bytes":48210}
}
```

## Implementation hints

- Library to use: `weasyprint` (HTML+CSS to PDF, embeds fonts, ATS-safe
  text). Two Jinja templates committed to
  `rova_agent/tools/render/templates/`.
- External API key needed: none.
- Sandbox notes: pip add `weasyprint`, system deps `pango`, `cairo`,
  `gdk-pixbuf` — add to Dockerfile.
- Test fixture: `tests/fixtures/resume_pdf_render/sample_input.json`;
  test asserts PDF is parseable and contains expected text strings.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_resume_pdf_render.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
