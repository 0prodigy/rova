-- products/seo-auditor — migration 002_findings_and_plans
-- Slice 0c: backing storage for the on-page-audit + action-plan-compile skills.
-- Findings are LLM-generated SEO issues per page; action_plans synthesise them
-- into a prioritised 4-week roadmap; action_plan_summaries holds the executive
-- summary for the audit (one row per audit).

CREATE TABLE IF NOT EXISTS ext_seo_auditor.findings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audit_id uuid NOT NULL REFERENCES ext_seo_auditor.audits(id) ON DELETE CASCADE,
  page_id uuid NOT NULL REFERENCES ext_seo_auditor.pages(id) ON DELETE CASCADE,
  category text NOT NULL,
  severity text NOT NULL,
  finding text NOT NULL,
  recommendation text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_findings_audit_id ON ext_seo_auditor.findings(audit_id);
CREATE INDEX IF NOT EXISTS ix_findings_severity ON ext_seo_auditor.findings(severity);

CREATE TABLE IF NOT EXISTS ext_seo_auditor.action_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audit_id uuid NOT NULL REFERENCES ext_seo_auditor.audits(id) ON DELETE CASCADE,
  priority int NOT NULL,
  timeframe text NOT NULL,
  action text NOT NULL,
  expected_impact text NOT NULL,
  effort_estimate text NOT NULL,
  related_finding_ids uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_action_plans_audit_id ON ext_seo_auditor.action_plans(audit_id);

CREATE TABLE IF NOT EXISTS ext_seo_auditor.action_plan_summaries (
  audit_id uuid PRIMARY KEY REFERENCES ext_seo_auditor.audits(id) ON DELETE CASCADE,
  summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
