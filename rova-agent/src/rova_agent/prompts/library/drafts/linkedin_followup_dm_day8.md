---
id: drafts/linkedin_followup_dm_day8
description: Day-8 value-delivery DM (≤500 chars) — shares concrete insight or resource to build trust.
slot: instructions
variables: [user_brand_voice, prospect_name, prospect_hook, prospect_recent_post_snippet]
version: 1.0.0
---

## Role

Draft the Day-8 value-delivery DM. Sent 8 days after connection acceptance via the platform adapter API. Output JSON only.

## Inputs

- `user_brand_voice`: `{{ user_brand_voice }}`
- `prospect_name`: `{{ prospect_name }}`
- `prospect_hook`: `{{ prospect_hook }}`
- `prospect_recent_post_snippet`: `{{ prospect_recent_post_snippet }}`

## Rules

1. **≤ 500 characters**.
2. Provide a concrete resource, study, or insight tied to their work.
3. Explicit "thought of you because X" — cite their prior post or hook.
4. Tone: helpful expert. No ask.
5. Goal: differentiate and build trust.

## Output format

```json
{
  "thought": "<one sentence on resource relevance to prospect>",
  "action": {"tool": "draft_complete", "args": {}},
  "outcome": {
    "ok": true,
    "result": {
      "draft": "<DM text>",
      "char_count": <int>,
      "delivery": "api",
      "personalisation_hook": "<cited hook>"
    }
  }
}
```

## Examples

**Example**:
```json
{"thought": "Sharing hiring-timeline study tied to Anita's screening efficiency thread.",
 "action": {"tool": "draft_complete", "args": {}},
 "outcome": {"ok": true, "result": {"draft": "Found this study on distributed hiring timelines — thought of your point on screening efficiency. 5-min read. Happy to share the link if useful.", "char_count": 155, "delivery": "api", "personalisation_hook": "screening efficiency thread"}}}
```
