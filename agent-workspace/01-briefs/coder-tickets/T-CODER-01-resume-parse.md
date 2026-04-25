# T-CODER-01 — resume_parse

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P1
**Wave dependency:** none

## Why this is missing

Jobright's happy path begins with the user uploading a PDF or DOCX resume.
Existing tools (`web_fetch`, `bash_exec`, file toolkit) cannot reliably extract
structured fields (sections, skills, work history dates) from binary resume
formats. The executor LLM cannot read PDF/DOCX bytes directly. Without this
tool, every downstream feature (tailor, match, ATS score, PDF render) is
blocked.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "resume_parse"
    description: str = "Extract structured fields from a PDF/DOCX resume file."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    file_path: str  # absolute path to .pdf or .docx in goal sandbox
    schema_version: str = "v1"  # bump if we change the output schema
```

Returns:
```json
{
  "schema_version": "v1",
  "name": "...",
  "email": "...",
  "phone": "...",
  "links": ["https://..."],
  "summary": "...",
  "skills": ["python", "kubernetes"],
  "work": [
    {"company": "...", "title": "...", "start": "2022-01", "end": "present",
     "bullets": ["..."]}
  ],
  "education": [{"school": "...", "degree": "...", "year": 2018}],
  "raw_text": "<full text fallback>"
}
```

## example_args / example_return

```json
{
  "example_args": { "file_path": "/sandbox/goals/abc/uploads/resume.pdf" },
  "example_return": {
    "schema_version": "v1",
    "name": "Jane Smith",
    "email": "jane@example.com",
    "skills": ["python", "react"],
    "work": [{"company": "Acme", "title": "SWE", "start": "2021-06",
              "end": "present", "bullets": ["Shipped X"]}],
    "raw_text": "Jane Smith\njane@example.com\n..."
  }
}
```

## Implementation hints

- Library to use: `pypdf` for PDF, `python-docx` for DOCX, fall back to
  `unstructured` if extraction is sparse. Use a small LLM call (litellm proxy)
  to coerce raw text into the structured schema; deterministic regex first,
  LLM only for skills/section segmentation.
- External API key needed: none — local parsing + already-allowed LiteLLM.
- Sandbox notes: pip add `pypdf`, `python-docx`. No new egress.
- Test fixture: `tests/fixtures/resume_parse/sample.pdf`,
  `tests/fixtures/resume_parse/sample.docx`, expected JSON in `expected.json`.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_resume_parse.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
