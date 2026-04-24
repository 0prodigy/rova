---
id: drafts/linkedin_warmup_comment
description: Drafts a warm-up comment (≤300 chars) on a target recruiter's LinkedIn post, 7–5 days before connection request.
slot: instructions
variables: [user_brand_voice, prospect_name, prospect_recent_post_snippet]
version: 1.0.0
---

## Role

Draft a LinkedIn comment on a prospect's post. Output JSON only.

## Inputs

- `user_brand_voice`: `{{ user_brand_voice }}`
- `prospect_name`: `{{ prospect_name }}`
- `prospect_recent_post_snippet`: `{{ prospect_recent_post_snippet }}`

## Rules

1. **≤ 300 characters** (playbook §7, warm-up engagement).
2. Add insight or a concrete example — do not just agree.
3. Peer-to-peer tone. No ask. No pitch.
4. Never mention AI, automation, or Rova.
5. Deliver via `adapter_post_comment` (API, not deeplink — public comment on their post).

## Output format

```json
{
  "thought": "<one sentence on angle added to their post>",
  "action": {"tool": "draft_complete", "args": {}},
  "outcome": {
    "ok": true,
    "result": {
      "draft": "<comment text>",
      "char_count": <int>,
      "delivery": "api",
      "personalisation_hook": "<specific idea from their post>"
    }
  }
}
```

## Examples

**Example**:
```json
{"thought": "Building on Anita's async hiring observation with a concrete counterpoint.",
 "action": {"tool": "draft_complete", "args": {}},
 "outcome": {"ok": true, "result": {"draft": "Async interviews cut our time-to-offer by 40%—but structured scoring rubrics were the real unlock. Same pattern on your end?", "char_count": 132, "delivery": "api", "personalisation_hook": "async hiring observation"}}}
```
