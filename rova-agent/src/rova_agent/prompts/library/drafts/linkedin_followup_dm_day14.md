---
id: drafts/linkedin_followup_dm_day14
description: Day-14 soft-conversion DM (≤500 chars) — opens dialogue with a question, not a pitch.
slot: instructions
variables: [user_brand_voice, prospect_name, prospect_hook, goal_metric]
version: 1.0.0
---

## Role

Draft the Day-14 final-touch DM. Sent 14 days after connection acceptance via the platform adapter API. This is the last automated touch; if no reply, switch to email or mark inactive. Output JSON only.

## Inputs

- `user_brand_voice`: `{{ user_brand_voice }}`
- `prospect_name`: `{{ prospect_name }}`
- `prospect_hook`: `{{ prospect_hook }}`
- `goal_metric`: `{{ goal_metric }}` — informs soft-ask angle (role being targeted).

## Rules

1. **≤ 500 characters**.
2. Ask a question that leads to conversation, not a pitch for a job.
3. Offer specific value or willingness to brainstorm.
4. Tone: conversational, confident.
5. No desperation. No "just checking in." No direct "do you have openings?"

## Output format

```json
{
  "thought": "<one sentence on conversation angle chosen>",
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
{"thought": "Soft-close by asking about AI screening adoption, relevant to goal_metric (ML eng role).",
 "action": {"tool": "draft_complete", "args": {}},
 "outcome": {"ok": true, "result": {"draft": "How's your team handling AI-assisted screening for technical roles? We've tested a few approaches and seen mixed results. Happy to brainstorm if useful.", "char_count": 159, "delivery": "api", "personalisation_hook": "AI-assisted screening relevance"}}}
```
