# T-CODER-06 — email_send

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P1
**Wave dependency:** none

## Why this is missing

The daily digest, interview reminders, and "your tailored resume is ready"
notifications must reach the user out-of-band. Nothing in the existing tool
set delivers email. ADR-022's egress deny-all means we need an explicit
provider and allow-list. This is also the unblocker for T-CODER-09 (job
alert ingestion / digest cron).

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "email_send"
    description: str = "Send a transactional email to a user via configured SMTP/Resend provider."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    to: str  # email address; must match an authorized user_id email
    subject: str
    body_markdown: str  # rendered to HTML server-side
    attachments: list[dict] | None = None  # [{filename, mime, base64}]
    template: str | None = None  # optional named template (digest, interview)
    template_vars: dict | None = None
```

Returns:
```json
{ "message_id": "...", "provider": "resend|smtp", "status": "queued" }
```

## example_args / example_return

```json
{
  "example_args": {
    "to": "jane@example.com",
    "subject": "Your 5 best matches today",
    "body_markdown": "# Top matches\n- ...",
    "template": "daily_digest",
    "template_vars": {"matches": []}
  },
  "example_return": {"message_id": "re_abc", "provider": "resend", "status": "queued"}
}
```

## Implementation hints

- Library to use: `resend` SDK as primary, `aiosmtplib` as fallback. Wrap
  both behind a small provider interface so dev runs against MailHog and
  prod against Resend.
- External API key needed: `RESEND_API_KEY` (or `SMTP_HOST/PORT/USER/PASS`
  for self-host). Read from settings.
- Sandbox notes: egress allow-list `api.resend.com`. Enforce
  `to == authenticated user.email` in tool body — never allow sending to
  arbitrary recipients (anti-spam guard).
- Test fixture: `tests/fixtures/email_send/digest_payload.json`. Use a
  fake provider in tests; assert the rendered HTML contains expected fields.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_email_send.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
