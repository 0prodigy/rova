---
name: on-page-audit
description: For each crawled page in an audit, ask an LLM to enumerate on-page SEO issues and persist them as ext_seo_auditor.findings rows.
inputs:
  type: object
  required: [audit_id]
  properties:
    audit_id:
      type: string
      format: uuid
      description: ext_seo_auditor.audits.id whose pages should be analysed.
    model_role:
      type: string
      enum: [rova-plan, rova-exec, rova-classify]
      default: rova-exec
      description: LiteLLM role group routing the per-page analysis call. Use rova-exec for the cheap/fast 50-call shape (10 pages * ~5 findings).
outputs:
  type: object
  required: [audit_id, findings_count, pages_analyzed]
  properties:
    audit_id:
      type: string
      format: uuid
    findings_count:
      type: integer
    pages_analyzed:
      type: integer
tables:
  - ext_seo_auditor.pages
  - ext_seo_auditor.findings
risk_class: low
---

For each row in `ext_seo_auditor.pages` matching `audit_id`, send a structured
JSON-mode chat completion through the LiteLLM proxy (`rova-exec` role by default,
which routes to `openai/gpt-4o-mini`). The LLM is asked to enumerate 3-8 on-page
SEO findings per page across the categories `title`, `meta_description`,
`headings`, `content_depth`, `internal_links`, `keywords`, `schema_markup`. Each
finding is parsed by Pydantic v2 (`PageAudit { findings: list[Finding] }`) and
inserted into `ext_seo_auditor.findings` with category, severity, finding text,
and recommendation.

Resilience:
- One retry on Pydantic parse failure with the same prompt.
- Three consecutive parse failures on the same page trips the stuck-loop guard
  (raises `PageAuditParseError`) — surface, don't paper over.
- Pages are processed sequentially. Bursting concurrent calls would muddy the
  per-run cost view + Langfuse traces and gain little for 10-page audits.
