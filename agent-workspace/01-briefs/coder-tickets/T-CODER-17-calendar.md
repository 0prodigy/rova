# T-CODER-17 — calendar (read + create)

**Status:** open
**Filed by:** coder (simulation)
**Filed at:** 2026-04-25
**Priority:** P2
**Wave dependency:** none

## Why this is missing

Suggesting interview slots and writing them back to the user's calendar
needs OAuth'd read+write to Google Calendar / Microsoft 365. Nothing in
the existing tool set handles OAuth or calendar APIs. Filed as one ticket
that ships a small two-method tool (`calendar_read_busy`,
`calendar_create_event`) sharing one auth surface.

## Proposed signature

```python
class Tool(BaseTool):
    name: str = "calendar"
    description: str = "Read busy slots or create events on the user's connected calendar."
    args_schema: type[BaseModel] = Args
    async def _arun(self, **kwargs) -> dict: ...
```

```python
class Args(BaseModel):
    op: str  # "read_busy" | "create_event"
    # read_busy
    start: str | None = None  # ISO8601
    end: str | None = None
    # create_event
    title: str | None = None
    description: str | None = None
    start_at: str | None = None
    end_at: str | None = None
    attendees: list[str] | None = None
    location_or_link: str | None = None
```

Returns (read_busy):
```json
{ "busy": [{"start":"2026-04-26T15:00:00Z","end":"2026-04-26T16:00:00Z"}] }
```

Returns (create_event):
```json
{ "event_id": "...", "ical_uid": "...", "html_link": "..." }
```

## example_args / example_return

```json
{
  "example_args": {"op":"create_event","title":"Phone screen — Acme","start_at":"2026-04-28T17:00:00Z","end_at":"2026-04-28T17:30:00Z","attendees":["recruiter@acme.com"],"location_or_link":"https://meet.google.com/abc"},
  "example_return": {"event_id":"evt_123","ical_uid":"abc@google.com","html_link":"https://calendar.google.com/event?eid=evt_123"}
}
```

## Implementation hints

- Library to use: `google-api-python-client` for Google,
  `msgraph-sdk` for Microsoft. OAuth tokens stored per-user in secrets vault;
  refresh on 401. Keep provider abstraction thin.
- External API key needed: per-user OAuth tokens (`google_calendar`,
  `ms_calendar`) plus app-level client_id/secret.
- Sandbox notes: egress allow-list `www.googleapis.com`,
  `graph.microsoft.com`. New pip deps.
- Test fixture: `tests/fixtures/calendar/freebusy.json`,
  `event_created.json`. Mock the OAuth client.

## Acceptance

- [ ] `cd rova-agent && uv run pytest tests/tools/test_calendar.py -q` passes.
- [ ] Tool registered in `rova_agent/tools/__init__.py` TOOLS list.
- [ ] Tool description ≤ 1 line; args_schema doc strings present.
- [ ] No secrets in code; reads keys from settings.
