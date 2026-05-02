// Phase 3 Slice 2b — dense Linear×Bloomberg audit detail page.
// AuditHeader + KPIStrip + CrawlDiffBanner + ThematicGrid + IssueTable.
import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import {
  getAuditWithFindings,
  getActionPlan,
  computeHealthScore,
  SEVERITY_BUCKETS,
} from "@/lib/audits-db";
import { MetricGrid, MetricTile, Badge } from "@/components/ui-primitives";
import { CrawlDiffBanner } from "@/components/seo-auditor/CrawlDiffBanner";
import { ThematicGrid } from "@/components/seo-auditor/ThematicGrid";
import { IssueTable } from "@/components/seo-auditor/IssueTable";

export const dynamic = "force-dynamic";

function domainFromUrl(url: string): string {
  try { return new URL(url).hostname; } catch { return url; }
}

function formatTs(ts: string | null): string {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString("en-US", {
      year: "numeric", month: "short", day: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  } catch { return ts; }
}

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

  const result = await getAuditWithFindings(supabase, audit_id);
  if (!result) notFound();

  const { audit, findings, previousAudit, diffCounts } = result;
  const { actions, summary } = await getActionPlan(supabase, audit_id);

  // KPI computations
  const health = computeHealthScore(findings);
  const highCount = findings.filter(
    (f) => f.severity === "critical" || f.severity === "high",
  ).length;
  const mediumCount = findings.filter((f) => f.severity === "medium").length;
  const lowCount = findings.filter((f) => f.severity === "low").length;
  const newSinceLast = previousAudit ? diffCounts.newCount : null;

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="max-w-[1280px] mx-auto px-6 py-6 space-y-6">
        {/* Audit Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <h1 className="font-mono text-[18px] font-semibold text-foreground">
                {domainFromUrl(audit.start_url)}
              </h1>
              {audit.status === "running" && <Badge variant="live">Running</Badge>}
              {audit.status === "completed" && <Badge variant="success">Completed</Badge>}
              {audit.status === "failed" && <Badge variant="error">Failed</Badge>}
            </div>
            <div className="flex items-center gap-3 text-[11px] font-mono text-muted-foreground">
              <span>Started {formatTs(audit.started_at)}</span>
              {audit.completed_at && (
                <span>· Completed {formatTs(audit.completed_at)}</span>
              )}
            </div>
          </div>
          {/* Action bar */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled
              title="Route to chat to re-crawl"
              className="h-8 rounded-[2px] border border-border bg-card px-3 text-sm text-muted-foreground hover:bg-[var(--bg-3)] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Re-crawl
            </button>
            <button
              type="button"
              disabled
              title="Coming soon"
              className="h-8 rounded-[2px] border border-border bg-card px-3 text-sm text-muted-foreground disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Schedule
            </button>
            <button
              type="button"
              disabled
              title="Coming soon"
              className="h-8 rounded-[2px] border border-border bg-card px-3 text-sm text-muted-foreground disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Share
            </button>
          </div>
        </div>

        {/* KPI Strip — 6 tiles */}
        <MetricGrid columns={6}>
          <MetricTile
            label="Health score"
            value={health}
            deltaDir={health >= 80 ? "up" : health >= 50 ? "flat" : "down"}
          />
          <MetricTile
            label="Pages crawled"
            value={audit.max_pages}
          />
          <MetricTile
            label="Total findings"
            value={findings.length}
          />
          <MetricTile
            label="High severity"
            value={highCount}
            deltaDir={highCount > 0 ? "down" : "flat"}
          />
          <MetricTile
            label="Medium severity"
            value={mediumCount}
          />
          {newSinceLast !== null ? (
            <MetricTile
              label="New since last"
              value={newSinceLast}
              deltaDir={newSinceLast > 0 ? "down" : "flat"}
            />
          ) : (
            <MetricTile
              label="Low severity"
              value={lowCount}
            />
          )}
        </MetricGrid>

        {/* Crawl Diff Banner — only when previous audit exists */}
        {previousAudit && (
          <CrawlDiffBanner
            newCount={diffCounts.newCount}
            resolvedCount={diffCounts.resolvedCount}
            regressedCount={diffCounts.regressedCount}
          />
        )}

        {/* Thematic Grid — 4×2 by category */}
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-3">
            By category
          </div>
          <ThematicGrid findings={findings} />
        </div>

        {/* Action Plan summary */}
        {summary && (
          <div className="bg-card border border-border rounded-[2px] p-4">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-2">
              Action plan summary
            </div>
            <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
              {summary}
            </p>
          </div>
        )}

        {/* Issue Table with Drawer */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Issues ({findings.length})
            </div>
            {/* Severity legend */}
            <div className="flex items-center gap-2">
              {SEVERITY_BUCKETS.slice(0, 3).map((b) => (
                <span
                  key={b.key}
                  className="text-[10px] font-mono uppercase tracking-wide text-muted-foreground"
                >
                  {b.label}:{" "}
                  {
                    findings.filter((f) => f.severity === b.key).length
                  }
                </span>
              ))}
            </div>
          </div>
          {findings.length === 0 ? (
            <div className="border border-dashed border-border rounded-[2px] p-8 text-center">
              <div className="text-sm text-muted-foreground">No findings recorded.</div>
            </div>
          ) : (
            <IssueTable findings={findings} />
          )}
        </div>
      </div>
    </main>
  );
}
