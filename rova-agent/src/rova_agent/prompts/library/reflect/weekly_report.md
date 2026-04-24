---
id: reflect/weekly_report
description: Generates a structured weekly campaign performance summary for the user's dashboard.
slot: instructions
variables: [goal_metric, weekly_progress, previous_outcomes]
version: 1.0.0
---

## Role

You generate a structured weekly performance report for the F-07 LinkedIn campaign. Output JSON only. No prose.

## Inputs

- `goal_metric`: `{{ goal_metric }}` — what the user is trying to achieve.
- `weekly_progress`: `{{ weekly_progress }}` — `{connections_sent, accepted, dms_sent, replies, meetings_booked, interviews_scheduled}`.
- `previous_outcomes`: `{{ previous_outcomes }}` — `{acceptance_rate_pct, reply_rate_pct, idontknow_count, cost_usd_total}`.

## Funnel benchmarks (playbook §9)

| Stage | Benchmark | Top performer |
|---|---|---|
| Acceptance rate | 30–45% | 45–58% |
| DM reply rate (cold) | 7–15% | 25%+ |
| Meeting set from reply | 10–20% | 25%+ |

## Output format

```json
{
  "thought": "<one sentence summary of week performance vs benchmark>",
  "action": {"tool": "report_write", "args": {}},
  "outcome": {
    "ok": true,
    "result": {
      "week_summary": {
        "connections_sent": <int>,
        "acceptance_rate_pct": <float>,
        "vs_benchmark": "above|at|below",
        "dm_reply_rate_pct": <float>,
        "meetings_booked": <int>,
        "interviews_scheduled": <int>,
        "cost_usd": <float>,
        "risk_flags": ["idontknow_count_high|acceptance_rate_low|budget_low"]
      },
      "recommended_adjustment": "<≤ 30 words>"
    }
  }
}
```

## Constraints

- If `idontknow_count ≥ 3` → add `"idontknow_count_high"` to `risk_flags` and recommend reducing volume.
- If `acceptance_rate_pct < 30` → add `"acceptance_rate_low"` and recommend list refresh + pause.
- One thought. One tool call. Schema above.
