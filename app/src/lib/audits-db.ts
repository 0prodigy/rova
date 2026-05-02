// Phase 1 Slice 1a — Supabase Cloud reads via service-role JS client.
// Phase 2 Slice 2b — multi-tenant: callers pass an authed Supabase client
// (typically the SSR client carrying the user's session). RLS on
// ext_seo_auditor.* enforces user_id = auth.uid(); the helpers below no
// longer construct a service-role client themselves so app routes cannot
// accidentally bypass tenancy.
import type { SupabaseClient } from "@supabase/supabase-js";

export type AuditRow = {
  id: string;
  start_url: string;
  max_pages: number;
  status: string;
  started_at: string | null;
  completed_at: string | null;
};

export type FindingRow = {
  id: string;
  category: string;
  severity: string;
  finding: string;
  recommendation: string;
};

export type ActionPlanRow = {
  id: string;
  priority: number;
  timeframe: string;
  action: string;
  expected_impact: string;
  effort_estimate: string;
};

export type ActionPlanSummaryRow = {
  audit_id: string;
  summary: string;
};

export type AuditCounts = {
  findings: number;
  actions: number;
};

const AUDIT_COLUMNS =
  "id, start_url, max_pages, status, started_at, completed_at";

function db(client: SupabaseClient) {
  return client.schema("ext_seo_auditor");
}

export async function listAudits(client: SupabaseClient): Promise<AuditRow[]> {
  const { data, error } = await db(client)
    .from("audits")
    .select(AUDIT_COLUMNS)
    .order("started_at", { ascending: false, nullsFirst: false });
  if (error) throw new Error(`listAudits: ${error.message}`);
  return (data ?? []) as AuditRow[];
}

export async function getAudit(
  client: SupabaseClient,
  id: string,
): Promise<AuditRow | null> {
  const { data, error } = await db(client)
    .from("audits")
    .select(AUDIT_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`getAudit: ${error.message}`);
  return (data ?? null) as AuditRow | null;
}

// Severity ordering critical → high → medium → low → info, then category, finding.
// PostgREST has no SQL CASE equivalent — sort client-side using SEVERITY_BUCKETS.
const SEVERITY_RANK: Record<string, number> = {
  critical: 1,
  high: 2,
  medium: 3,
  low: 4,
  info: 5,
};

export async function getFindings(
  client: SupabaseClient,
  auditId: string,
): Promise<FindingRow[]> {
  const { data, error } = await db(client)
    .from("findings")
    .select("id, category, severity, finding, recommendation")
    .eq("audit_id", auditId);
  if (error) throw new Error(`getFindings: ${error.message}`);
  const rows = (data ?? []) as FindingRow[];
  return rows.sort((a, b) => {
    const sa = SEVERITY_RANK[a.severity] ?? 6;
    const sb = SEVERITY_RANK[b.severity] ?? 6;
    if (sa !== sb) return sa - sb;
    if (a.category !== b.category) return a.category.localeCompare(b.category);
    return a.finding.localeCompare(b.finding);
  });
}

export async function getActionPlan(
  client: SupabaseClient,
  auditId: string,
): Promise<{ actions: ActionPlanRow[]; summary: string | null }> {
  const schema = db(client);
  const [plansRes, summaryRes] = await Promise.all([
    schema
      .from("action_plans")
      .select(
        "id, priority, timeframe, action, expected_impact, effort_estimate",
      )
      .eq("audit_id", auditId)
      .order("priority", { ascending: true }),
    schema
      .from("action_plan_summaries")
      .select("summary")
      .eq("audit_id", auditId)
      .maybeSingle(),
  ]);
  if (plansRes.error) throw new Error(`getActionPlan.plans: ${plansRes.error.message}`);
  if (summaryRes.error) throw new Error(`getActionPlan.summary: ${summaryRes.error.message}`);
  return {
    actions: (plansRes.data ?? []) as ActionPlanRow[],
    summary: (summaryRes.data?.summary as string | undefined) ?? null,
  };
}

export async function getCounts(
  client: SupabaseClient,
  auditId: string,
): Promise<AuditCounts> {
  const schema = db(client);
  const [findingsRes, actionsRes] = await Promise.all([
    schema
      .from("findings")
      .select("id", { count: "exact", head: true })
      .eq("audit_id", auditId),
    schema
      .from("action_plans")
      .select("id", { count: "exact", head: true })
      .eq("audit_id", auditId),
  ]);
  if (findingsRes.error) throw new Error(`getCounts.findings: ${findingsRes.error.message}`);
  if (actionsRes.error) throw new Error(`getCounts.actions: ${actionsRes.error.message}`);
  return {
    findings: findingsRes.count ?? 0,
    actions: actionsRes.count ?? 0,
  };
}

export const SEVERITY_BUCKETS: ReadonlyArray<{
  key: string;
  label: string;
  className: string;
}> = [
  { key: "critical", label: "Critical", className: "text-red-600" },
  { key: "high", label: "High", className: "text-orange-600" },
  { key: "medium", label: "Medium", className: "text-yellow-700" },
  { key: "low", label: "Low", className: "text-blue-700" },
  { key: "info", label: "Info", className: "text-gray-500" },
];
