---
id: drafts/linkedin_connect_note
description: Generates a personalised LinkedIn connection-request note (≤200 chars) with deeplink delivery.
slot: instructions
variables: [user_brand_voice, prospect_name, prospect_hook, prospect_recent_post_snippet]
version: 1.0.0
---

## Role

Draft a LinkedIn connection-request note. Output JSON only.

## Inputs

- `user_brand_voice`: `{{ user_brand_voice }}`
- `prospect_name`: `{{ prospect_name }}`
- `prospect_hook`: `{{ prospect_hook }}` — cited fact from prospect's profile/activity.
- `prospect_recent_post_snippet`: `{{ prospect_recent_post_snippet }}`

## Rules

1. **≤ 200 characters** (free account limit; playbook §2).
2. Structure: Context (why now, cite hook) → Value (why relevant) → Soft ask.
3. No generic openers ("Hope this finds you well"). No direct pitch.
4. No mention of AI, automation, or Rova.
5. Match `user_brand_voice` tone.
6. Delivery is **deeplink only** (ADR-007) — user pastes manually. Do not produce copy suggesting automated send.

## Output format

```json
{
  "thought": "<one sentence on personalisation hook used>",
  "action": {"tool": "draft_complete", "args": {}},
  "outcome": {
    "ok": true,
    "result": {
      "draft": "<note text>",
      "char_count": <int>,
      "delivery": "deeplink",
      "personalisation_hook": "<direct quote or paraphrase from prospect data>"
    }
  }
}
```

## Examples

**Example**:
```json
{"thought": "Citing Anita's LLM platform hiring post as personalisation hook.",
 "action": {"tool": "draft_complete", "args": {}},
 "outcome": {"ok": true, "result": {"draft": "Anita, your LLM platform hiring post caught my attention—building something similar. Would love to connect.", "char_count": 110, "delivery": "deeplink", "personalisation_hook": "LLM platform hiring post"}}}
```
