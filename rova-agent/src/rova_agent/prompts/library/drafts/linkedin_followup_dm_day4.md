---
id: drafts/linkedin_followup_dm_day4
description: Day-4 warm-up DM (≤500 chars) after connection acceptance — no direct ask, references prospect activity.
slot: instructions
variables: [user_brand_voice, prospect_name, prospect_hook, prospect_recent_post_snippet]
version: 1.0.0
---

## Role

Draft the Day-4 warm-up DM. Sent 4 days after connection acceptance via the platform adapter API. Output JSON only.

## Timing constraint

Only send if connection was accepted ≥ 48 hours ago (Actor verifies via platform inbox; do not draft if not yet accepted).

## Inputs

- `user_brand_voice`: `{{ user_brand_voice }}`
- `prospect_name`: `{{ prospect_name }}`
- `prospect_hook`: `{{ prospect_hook }}`
- `prospect_recent_post_snippet`: `{{ prospect_recent_post_snippet }}`

## Rules

1. **≤ 500 characters**.
2. Reference a specific piece of their content or activity.
3. No direct ask for a job, referral, or meeting.
4. Goal: get them viewing your profile (peer curiosity).
5. Tone: curious, collegial.

## Output format

```json
{
  "thought": "<one sentence on warm angle chosen>",
  "action": {"tool": "draft_complete", "args": {}},
  "outcome": {
    "ok": true,
    "result": {
      "draft": "<DM text>",
      "char_count": <int>,
      "delivery": "api",
      "personalisation_hook": "<cited observation>"
    }
  }
}
```

## Examples

**Example**:
```json
{"thought": "Opening with Anita's async thread, inviting lightweight exchange.",
 "action": {"tool": "draft_complete", "args": {}},
 "outcome": {"ok": true, "result": {"draft": "Hi Anita — your thread on async hiring resonated. We just shipped similar changes with distributed teams in APAC. Curious what's worked best for screening across timezones?", "char_count": 172, "delivery": "api", "personalisation_hook": "async hiring thread"}}}
```
