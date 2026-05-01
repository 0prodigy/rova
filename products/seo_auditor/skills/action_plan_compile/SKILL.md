---
name: action-plan-compile
description: Synthesise all ext_seo_auditor.findings rows for an audit into a prioritised 4-week action plan + executive summary via a single LLM call.
inputs:
  type: object
  required: [audit_id]
  properties:
    audit_id:
      type: string
      format: uuid
      description: ext_seo_auditor.audits.id whose findings should be compiled.
    model_role:
      type: string
      enum: [rova-plan, rova-exec, rova-classify]
      default: rova-plan
      description: LiteLLM role group routing the synthesis call. rova-plan picks the heavier-reasoning model — one call only, so spending on quality is fine here.
outputs:
  type: object
  required: [audit_id, actions_count, summary]
  properties:
    audit_id:
      type: string
      format: uuid
    actions_count:
      type: integer
    summary:
      type: string
tables:
  - ext_seo_auditor.findings
  - ext_seo_auditor.action_plans
  - ext_seo_auditor.action_plan_summaries
risk_class: low
---

Reads every `ext_seo_auditor.findings` row for the audit, hands them to one
`rova-plan`-routed LiteLLM completion, and asks for:
- 5-10 prioritised actions across `week-1`..`week-4` timeframes, each with an
  effort estimate and the finding ids it addresses;
- one 2-3 sentence executive summary.

Each action lands in `ext_seo_auditor.action_plans` (priority + timeframe +
related_finding_ids[]); the summary lands in `ext_seo_auditor.action_plan_summaries`
keyed on audit_id (`PRIMARY KEY` enforces one summary per audit; rerunning
the skill upserts).

Resilience:
- One retry on Pydantic parse failure with the same prompt.
- Three failures trips the stuck-loop guard (raises `ActionPlanParseError`).
- `related_finding_ids` returned by the LLM are filtered against the real set
  of finding ids fetched at the start of the call; unknown ids are dropped
  (don't reject the whole plan over one hallucinated id).
