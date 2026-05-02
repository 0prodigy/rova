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

// ── Phase 3 Slice 2b — KPI/aggregate helpers ─────────────────────────────────

export type AuditKpis = {
  totalDomains: number;
  activeCrawls: number;
  avgHealth: number;
  openHighSev: number;
};

/** Composite health score: 100 - (high*5 + medium*2 + low*1), clamped 0–100. */
export function computeHealthScore(findings: Array<{ severity: string }>): number {
  let score = 100;
  for (const f of findings) {
    if (f.severity === "critical" || f.severity === "high") score -= 5;
    else if (f.severity === "medium") score -= 2;
    else if (f.severity === "low") score -= 1;
  }
  return Math.max(0, Math.min(100, score));
}

/**
 * Aggregate KPIs for the ribbon on the /audits list page.
 * RLS is enforced by the caller-supplied authed client.
 */
export async function aggregateAuditKpis(
  client: SupabaseClient,
): Promise<AuditKpis> {
  const schema = db(client);

  // All audits (RLS scoped to current user)
  const auditsRes = await schema
    .from("audits")
    .select("id, start_url, status");
  if (auditsRes.error) throw new Error(`aggregateAuditKpis.audits: ${auditsRes.error.message}`);
  const audits = (auditsRes.data ?? []) as Array<{
    id: string;
    start_url: string;
    status: string;
  }>;

  // Unique domains
  const domains = new Set(
    audits.map((a) => {
      try { return new URL(a.start_url).hostname; } catch { return a.start_url; }
    }),
  );
  const totalDomains = domains.size;
  const activeCrawls = audits.filter((a) => a.status === "running").length;

  if (audits.length === 0) {
    return { totalDomains, activeCrawls, avgHealth: 0, openHighSev: 0 };
  }

  // Findings for health + high-sev count
  const findingsRes = await schema
    .from("findings")
    .select("audit_id, severity");
  if (findingsRes.error) throw new Error(`aggregateAuditKpis.findings: ${findingsRes.error.message}`);
  const allFindings = (findingsRes.data ?? []) as Array<{
    audit_id: string;
    severity: string;
  }>;

  // Group findings by audit_id for per-audit health
  const byAudit = new Map<string, typeof allFindings>();
  for (const f of allFindings) {
    if (!byAudit.has(f.audit_id)) byAudit.set(f.audit_id, []);
    byAudit.get(f.audit_id)!.push(f);
  }

  let totalHealth = 0;
  for (const audit of audits) {
    const fRows = byAudit.get(audit.id) ?? [];
    totalHealth += computeHealthScore(fRows);
  }
  const avgHealth = Math.round(totalHealth / audits.length);

  const openHighSev = allFindings.filter(
    (f) => f.severity === "critical" || f.severity === "high",
  ).length;

  return { totalDomains, activeCrawls, avgHealth, openHighSev };
}

/**
 * Single-call helper: audit row + findings + diff vs previous run for same domain.
 * RLS enforced via caller-supplied authed client.
 */
export type AuditWithFindings = {
  audit: AuditRow;
  findings: FindingRow[];
  previousAudit: AuditRow | null;
  diffCounts: { newCount: number; resolvedCount: number; regressedCount: number };
};

export async function getAuditWithFindings(
  client: SupabaseClient,
  auditId: string,
): Promise<AuditWithFindings | null> {
  const audit = await getAudit(client, auditId);
  if (!audit) return null;

  const [findings, previousAudit] = await Promise.all([
    getFindings(client, auditId),
    getPreviousAuditForDomain(client, audit.start_url, auditId),
  ]);

  let diffCounts = { newCount: 0, resolvedCount: 0, regressedCount: 0 };

  if (previousAudit) {
    const prevFindings = await getFindings(client, previousAudit.id);
    const prevTexts = new Set(prevFindings.map((f) => `${f.category}::${f.finding}`));
    const currTexts = new Set(findings.map((f) => `${f.category}::${f.finding}`));

    diffCounts = {
      newCount: [...currTexts].filter((t) => !prevTexts.has(t)).length,
      resolvedCount: [...prevTexts].filter((t) => !currTexts.has(t)).length,
      regressedCount: findings.filter(
        (f) =>
          prevFindings.some(
            (pf) =>
              pf.category === f.category &&
              pf.finding === f.finding &&
              SEVERITY_RANK[f.severity] < SEVERITY_RANK[pf.severity],
          ),
      ).length,
    };
  }

  return { audit, findings, previousAudit, diffCounts };
}

/**
 * Returns the most recent completed audit for the same domain before beforeAuditId.
 */
export async function getPreviousAuditForDomain(
  client: SupabaseClient,
  startUrl: string,
  beforeAuditId: string,
): Promise<AuditRow | null> {
  // Normalize to hostname for domain comparison
  let domain: string;
  try {
    domain = new URL(startUrl).hostname;
  } catch {
    domain = startUrl;
  }

  const { data, error } = await db(client)
    .from("audits")
    .select(AUDIT_COLUMNS)
    .neq("id", beforeAuditId)
    .eq("status", "completed")
    .order("started_at", { ascending: false, nullsFirst: false });

  if (error) throw new Error(`getPreviousAuditForDomain: ${error.message}`);
  const rows = (data ?? []) as AuditRow[];

  // Filter client-side to match hostname (PostgREST lacks LIKE/regex on schema)
  const match = rows.find((r) => {
    try {
      return new URL(r.start_url).hostname === domain;
    } catch {
      return r.start_url === domain;
    }
  });
  return match ?? null;
}
