// Phase 0 Slice 0d — direct Postgres reads for the SEO Auditor pages.
//
// We bypass the Supabase JS client + PostgREST here because:
//   1. ext_seo_auditor is not exposed via PostgREST (`[api].schemas` would
//      need to be set in supabase/config.toml + a Supabase restart).
//   2. Single-tenant, server-only, no RLS — the simpler path is `pg` which
//      is already in package.json.
//
// When auth lands (Phase 2), this collapses back into the Supabase server
// client with proper RLS on the public-facing tables.
import { Pool, type PoolClient } from "pg";

declare global {
  var __auditsPgPool: Pool | undefined;
}

function pool(): Pool {
  if (!global.__auditsPgPool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL not set");
    global.__auditsPgPool = new Pool({ connectionString: url, max: 4 });
  }
  return global.__auditsPgPool;
}

async function withClient<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    return await fn(c);
  } finally {
    c.release();
  }
}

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

export async function listAudits(): Promise<AuditRow[]> {
  return withClient(async (c) => {
    const r = await c.query<AuditRow>(
      `SELECT id, start_url, max_pages, status,
              started_at::text AS started_at,
              completed_at::text AS completed_at
       FROM ext_seo_auditor.audits
       ORDER BY started_at DESC NULLS LAST`,
    );
    return r.rows;
  });
}

export async function getAudit(id: string): Promise<AuditRow | null> {
  return withClient(async (c) => {
    const r = await c.query<AuditRow>(
      `SELECT id, start_url, max_pages, status,
              started_at::text AS started_at,
              completed_at::text AS completed_at
       FROM ext_seo_auditor.audits WHERE id = $1`,
      [id],
    );
    return r.rows[0] ?? null;
  });
}

// SQL ordering critical → high → medium → low → info, then category.
const SEVERITY_ORDER_SQL = `CASE severity
    WHEN 'critical' THEN 1
    WHEN 'high'     THEN 2
    WHEN 'medium'   THEN 3
    WHEN 'low'      THEN 4
    WHEN 'info'     THEN 5
    ELSE 6
  END`;

export async function getFindings(auditId: string): Promise<FindingRow[]> {
  return withClient(async (c) => {
    const r = await c.query<FindingRow>(
      `SELECT id, category, severity, finding, recommendation
       FROM ext_seo_auditor.findings
       WHERE audit_id = $1
       ORDER BY ${SEVERITY_ORDER_SQL}, category, finding`,
      [auditId],
    );
    return r.rows;
  });
}

export async function getActionPlan(
  auditId: string,
): Promise<{ actions: ActionPlanRow[]; summary: string | null }> {
  return withClient(async (c) => {
    const a = await c.query<ActionPlanRow>(
      `SELECT id, priority, timeframe, action, expected_impact, effort_estimate
       FROM ext_seo_auditor.action_plans
       WHERE audit_id = $1
       ORDER BY priority`,
      [auditId],
    );
    const s = await c.query<{ summary: string }>(
      `SELECT summary FROM ext_seo_auditor.action_plan_summaries
       WHERE audit_id = $1`,
      [auditId],
    );
    return { actions: a.rows, summary: s.rows[0]?.summary ?? null };
  });
}

export async function getCounts(auditId: string): Promise<AuditCounts> {
  return withClient(async (c) => {
    const f = await c.query<{ n: string }>(
      `SELECT COUNT(*)::text AS n FROM ext_seo_auditor.findings WHERE audit_id = $1`,
      [auditId],
    );
    const p = await c.query<{ n: string }>(
      `SELECT COUNT(*)::text AS n FROM ext_seo_auditor.action_plans WHERE audit_id = $1`,
      [auditId],
    );
    return { findings: Number(f.rows[0]?.n ?? 0), actions: Number(p.rows[0]?.n ?? 0) };
  });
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
