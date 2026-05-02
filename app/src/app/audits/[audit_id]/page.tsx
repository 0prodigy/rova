// Phase 0 Slice 0d — bare-minimum audit detail page.
// Phase 2 Slice 2b — multi-tenant: reads via the SSR Supabase client; RLS
// on every ext_seo_auditor.* table restricts the result to the signed-in
// user. Anonymous visitors are redirected to /login. A hit on someone
// else's audit_id surfaces as 404.
import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import {
  getAudit,
  getActionPlan,
  getFindings,
  getCounts,
  SEVERITY_BUCKETS,
  type FindingRow,
} from "@/lib/audits-db";

export const dynamic = "force-dynamic";

export default async function AuditDetailPage({
  params,
}: {
  params: Promise<{ audit_id: string }>;
}) {
  const { audit_id } = await params;
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const audit = await getAudit(supabase, audit_id);
  if (!audit) notFound();

  const [{ actions, summary }, findings, counts] = await Promise.all([
    getActionPlan(supabase, audit_id),
    getFindings(supabase, audit_id),
    getCounts(supabase, audit_id),
  ]);

  // Group findings by severity (already sorted critical → info from SQL).
  const grouped = new Map<string, FindingRow[]>();
  for (const bucket of SEVERITY_BUCKETS) grouped.set(bucket.key, []);
  for (const f of findings) {
    if (!grouped.has(f.severity)) grouped.set(f.severity, []);
    grouped.get(f.severity)!.push(f);
  }

  return (
    <main className="max-w-4xl mx-auto p-6 text-sm">
      <h1 className="text-2xl font-semibold mb-2 text-foreground">Audit · {audit.start_url}</h1>
      <p className="text-muted-foreground mb-1">
        Status: {audit.status} · Started: {audit.started_at ?? "—"} · Completed:{" "}
        {audit.completed_at ?? "—"}
      </p>
      <p className="text-muted-foreground mb-6">
        Pages crawled: {audit.max_pages} · Findings: {counts.findings} · Actions:{" "}
        {counts.actions}
      </p>

      <h2 className="text-xl font-semibold mt-6 mb-2">Action Plan</h2>
      {summary ? (
        <p className="mb-4 whitespace-pre-wrap">{summary}</p>
      ) : (
        <p className="mb-4 text-muted-foreground">No summary recorded.</p>
      )}
      {actions.length === 0 ? (
        <p className="text-muted-foreground">No actions recorded.</p>
      ) : (
        <table className="w-full border-collapse text-left mb-6">
          <thead>
            <tr className="border-b">
              <th className="p-2">Priority</th>
              <th className="p-2">Timeframe</th>
              <th className="p-2">Effort</th>
              <th className="p-2">Action</th>
              <th className="p-2">Expected impact</th>
            </tr>
          </thead>
          <tbody>
            {actions.map((a) => (
              <tr key={a.id} className="border-b align-top">
                <td className="p-2">{a.priority}</td>
                <td className="p-2">{a.timeframe}</td>
                <td className="p-2">{a.effort_estimate}</td>
                <td className="p-2">{a.action}</td>
                <td className="p-2">{a.expected_impact}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2 className="text-xl font-semibold mt-6 mb-2">Findings</h2>
      {SEVERITY_BUCKETS.map((bucket) => {
        const items = grouped.get(bucket.key) ?? [];
        if (items.length === 0) return null;
        return (
          <section key={bucket.key} className="mb-4">
            <h3 className={`text-base font-semibold ${bucket.className}`}>
              {bucket.label} ({items.length})
            </h3>
            <ul className="list-disc pl-6">
              {items.map((f) => (
                <li key={f.id} className="mb-1">
                  <span className="font-medium">{f.category}</span>: {f.finding} →{" "}
                  <span className="text-muted-foreground">{f.recommendation}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </main>
  );
}
