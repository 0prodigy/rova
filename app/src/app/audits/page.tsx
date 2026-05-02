// Phase 3 Slice 2b — dense Linear×Bloomberg list page.
// KPIRibbon + RunNowBar + AuditTable + ActiveCrawlsPanel.
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { listAudits, aggregateAuditKpis, computeHealthScore, getFindings } from "@/lib/audits-db";
import { MetricGrid, MetricTile, DataTable, Badge, Sparkline } from "@/components/ui-primitives";
import type { ColumnDef } from "@/components/ui-primitives";
import { RunNowBar } from "@/components/seo-auditor/RunNowBar";
import { ActiveCrawlsPanel } from "@/components/seo-auditor/ActiveCrawlsPanel";
import { SeverityChip } from "@/components/seo-auditor/SeverityChip";
import type { AuditRow } from "@/lib/audits-db";

export const dynamic = "force-dynamic";

function domainFromUrl(url: string): string {
  try { return new URL(url).hostname; } catch { return url; }
}

function formatTs(ts: string | null): string {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString("en-US", {
      month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
    });
  } catch { return ts; }
}

type AuditDisplayRow = {
  id: string;
  domain: string;
  health: number;
  pages: number;
  status: string;
  started: string;
  high: number;
  medium: number;
  low: number;
};

const AUDIT_COLUMNS: ColumnDef<AuditDisplayRow>[] = [
  {
    key: "domain",
    label: "Domain",
    render: (v, row) => (
      <Link
        href={`/audits/${row.id}`}
        className="font-mono text-xs text-[var(--teal)] hover:underline"
      >
        {String(v)}
      </Link>
    ),
  },
  {
    key: "health",
    label: "Health",
    numeric: true,
    render: (v) => {
      const score = Number(v);
      const color =
        score >= 80 ? "var(--green)"
        : score >= 50 ? "var(--amber)"
        : "var(--red)";
      return (
        <span
          className="font-mono tabular-nums text-xs font-semibold"
          style={{ color }}
        >
          {score}
        </span>
      );
    },
  },
  {
    key: "pages",
    label: "Pages",
    numeric: true,
  },
  {
    key: "high",
    label: "High",
    render: (v) =>
      Number(v) > 0 ? <SeverityChip severity="high" count={Number(v)} /> : <span className="text-muted-foreground text-xs">—</span>,
  },
  {
    key: "medium",
    label: "Med",
    render: (v) =>
      Number(v) > 0 ? <SeverityChip severity="medium" count={Number(v)} /> : <span className="text-muted-foreground text-xs">—</span>,
  },
  {
    key: "status",
    label: "Status",
    render: (v) => {
      const s = String(v);
      if (s === "running") return <Badge variant="live">Running</Badge>;
      if (s === "completed") return <Badge variant="success">Done</Badge>;
      if (s === "failed") return <Badge variant="error">Failed</Badge>;
      return <Badge variant="neutral">{s}</Badge>;
    },
  },
  {
    key: "started",
    label: "Started",
    render: (v) => (
      <span className="font-mono tabular-nums text-[11px] text-muted-foreground">
        {String(v)}
      </span>
    ),
  },
];

export default async function AuditsIndexPage() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [audits, kpis] = await Promise.all([
    listAudits(supabase),
    aggregateAuditKpis(supabase),
  ]);

  // Build display rows — compute health from findings for each audit.
  // For the list page we fetch all findings in one shot for performance.
  // If performance becomes an issue, swap to a counts-only query.
  const displayRows: AuditDisplayRow[] = await Promise.all(
    audits.map(async (a): Promise<AuditDisplayRow> => {
      let health = 100, high = 0, medium = 0, low = 0;
      try {
        const findings = await getFindings(supabase, a.id);
        health = computeHealthScore(findings);
        high = findings.filter((f) => f.severity === "high" || f.severity === "critical").length;
        medium = findings.filter((f) => f.severity === "medium").length;
        low = findings.filter((f) => f.severity === "low").length;
      } catch {
        // If findings fail, show default health
      }
      return {
        id: a.id,
        domain: domainFromUrl(a.start_url),
        health,
        pages: a.max_pages,
        status: a.status,
        started: formatTs(a.started_at),
        high,
        medium,
        low,
      };
    }),
  );

  // Sparkline mock: last 7 health scores (use available audits, pad with 100 if fewer)
  const healthHistory = displayRows.slice(0, 7).map((r) => r.health).reverse();
  while (healthHistory.length < 2) healthHistory.push(100);

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="max-w-[1280px] mx-auto px-6 py-6 space-y-6">
        {/* Page header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-foreground">
              Audits
            </h1>
            <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
              running on rova-engine v1
            </p>
          </div>
          <div className="w-80">
            <RunNowBar />
          </div>
        </div>

        {/* KPI Ribbon */}
        <MetricGrid columns={4}>
          <MetricTile
            label="Total domains"
            value={kpis.totalDomains}
            sparkline={healthHistory}
          />
          <MetricTile
            label="Active crawls"
            value={kpis.activeCrawls}
            deltaDir={kpis.activeCrawls > 0 ? "up" : "flat"}
          />
          <MetricTile
            label="Avg health"
            value={`${kpis.avgHealth}`}
            sparkline={healthHistory}
            deltaDir={kpis.avgHealth >= 80 ? "up" : kpis.avgHealth >= 50 ? "flat" : "down"}
          />
          <MetricTile
            label="Open high-sev"
            value={kpis.openHighSev}
            deltaDir={kpis.openHighSev > 0 ? "down" : "flat"}
          />
        </MetricGrid>

        {/* Main content grid */}
        <div className="flex gap-6">
          {/* Audit table */}
          <div className="flex-1 min-w-0 space-y-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              All audits ({audits.length})
            </div>
            {audits.length === 0 ? (
              <div className="border border-dashed border-border rounded-[2px] p-8 text-center">
                <div className="text-sm text-muted-foreground">No audits yet.</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  Enter a URL above to start your first audit.
                </div>
              </div>
            ) : (
              <DataTable<AuditDisplayRow>
                rows={displayRows}
                columns={AUDIT_COLUMNS}
              />
            )}
          </div>

          {/* Right rail: active crawls */}
          {audits.some((a) => a.status === "running") && (
            <div className="w-64 shrink-0">
              <ActiveCrawlsPanel audits={audits} />
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
