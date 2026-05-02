// Hero — main landing hero. RSC-safe.
import * as React from "react";
import Link from "next/link";
import { Badge } from "@/components/ui-primitives/Badge";
import { MetricGrid, MetricTile } from "@/components/ui-primitives/MetricGrid";
import { DataTable, ColumnDef } from "@/components/ui-primitives/DataTable";

type AuditRow = {
  domain: string;
  pages: string;
  findings: string;
  sev: string;
  status: string;
};

const AUDIT_ROWS: AuditRow[] = [
  { domain: "acme.com", pages: "2,140", findings: "38", sev: "7", status: "Done" },
  { domain: "techco.io", pages: "890", findings: "22", sev: "3", status: "Done" },
  { domain: "startup.ai", pages: "310", findings: "14", sev: "1", status: "Running" },
];

const AUDIT_COLS: ColumnDef<AuditRow>[] = [
  { key: "domain", label: "Domain" },
  { key: "pages", label: "Pages", numeric: true },
  { key: "findings", label: "Findings", numeric: true },
  { key: "sev", label: "High Sev", numeric: true },
  { key: "status", label: "Status" },
];

export function Hero() {
  return (
    <section
      className="relative overflow-hidden"
      style={{ background: "var(--bg-0)" }}
    >
      {/* Teal atmosphere (very subtle, ~5% opacity radial) */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-0 h-[600px] w-[900px] -translate-x-1/2 -translate-y-1/4"
        style={{
          background:
            "radial-gradient(ellipse at 50% 0%, rgba(52,224,187,0.05) 0%, transparent 70%)",
        }}
      />

      <div className="relative mx-auto max-w-[1280px] px-6 pb-24 pt-20">
        <div className="grid gap-16 lg:grid-cols-[1fr_1fr] lg:gap-12 lg:items-start">
          {/* Left: copy */}
          <div className="stagger flex flex-col gap-6">
            {/* Eyebrow */}
            <div className="flex items-center gap-3">
              <Badge variant="live">Running now</Badge>
              <span
                className="font-mono text-[11px] text-[var(--text-3)]"
                aria-label="live stats"
              >
                2,148 audits run &middot; 312 resumes tailored
              </span>
            </div>

            {/* Headline */}
            <h1
              className="font-display text-[40px] font-semibold leading-[1.15] tracking-[-0.03em] text-[var(--text-0)]"
              style={{ fontFamily: "var(--font-display)" }}
            >
              Your personal<br />
              autonomous<br />
              product factory.
            </h1>

            {/* Sub */}
            <p className="max-w-[460px] text-[15px] leading-[1.6] text-[var(--text-2)]">
              Rova ships AI products in domains where domain expertise is the moat
              — SEO audits, career ops, and more. One key. One stack. Days to ship
              a new product, not months.
            </p>

            {/* CTAs */}
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/login"
                className="inline-flex h-9 items-center rounded-[2px] bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-accent"
              >
                Start free &rarr;
              </Link>
              <Link
                href="/pricing"
                className="inline-flex h-9 items-center rounded-[2px] border border-border bg-[var(--bg-2)] px-5 text-sm font-medium text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)]"
              >
                See pricing
              </Link>
            </div>
          </div>

          {/* Right: faux dashboard */}
          <div
            className="flex flex-col gap-3 rounded-[2px] border border-border bg-[var(--bg-1)] p-4"
            style={{ boxShadow: "var(--shadow-2)" }}
            aria-label="Dashboard preview"
          >
            {/* Header row */}
            <div className="flex items-center justify-between border-b border-border pb-3">
              <span className="font-mono text-[11px] font-medium uppercase tracking-wide text-[var(--text-3)]">
                SEO Auditor — live run
              </span>
              <Badge variant="live">Active</Badge>
            </div>

            <MetricGrid columns={3}>
              <MetricTile
                label="Pages crawled"
                value="2,140"
                delta="+8.4%"
                deltaDir="up"
                sparkline={[80, 95, 88, 102, 110, 140, 134, 150, 160, 174]}
              />
              <MetricTile
                label="Findings"
                value="38"
                delta="-3"
                deltaDir="down"
                sparkline={[45, 42, 41, 40, 39, 38, 38, 37, 38, 38]}
              />
              <MetricTile
                label="High sev"
                value="7"
                sparkline={[12, 11, 10, 9, 8, 8, 7, 7, 7, 7]}
              />
            </MetricGrid>

            <DataTable rows={AUDIT_ROWS} columns={AUDIT_COLS} />
          </div>
        </div>
      </div>
    </section>
  );
}
