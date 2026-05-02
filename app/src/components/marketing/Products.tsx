// Products section — 2 product cards side-by-side. RSC-safe.
import * as React from "react";
import Link from "next/link";
import { Sparkline } from "@/components/ui-primitives/Sparkline";
import { Badge } from "@/components/ui-primitives/Badge";

export function Products() {
  return (
    <section
      className="border-t border-border"
      style={{ background: "var(--bg-0)" }}
    >
      <div className="mx-auto max-w-[1280px] px-6 py-20">
        {/* Heading */}
        <div className="mb-10">
          <span className="text-xs font-medium uppercase tracking-widest text-[var(--text-3)]">
            Products
          </span>
          <h2 className="mt-2 text-[22px] font-semibold leading-snug text-[var(--text-0)]">
            Two specialist agents. More on the way.
          </h2>
        </div>

        <div className="stagger grid gap-4 md:grid-cols-2">
          {/* SEO Auditor */}
          <div
            className="flex flex-col gap-4 rounded-[2px] border border-border bg-[var(--bg-2)] p-5"
            style={{ boxShadow: "var(--shadow-1)" }}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] font-medium uppercase tracking-widest text-[var(--text-3)]">
                  Product 01
                </div>
                <div className="mt-0.5 text-base font-semibold text-[var(--text-0)]">
                  SEO Auditor
                </div>
              </div>
              <Badge variant="live">Live</Badge>
            </div>

            <p className="text-[13px] leading-[1.55] text-[var(--text-2)]">
              Crawl any domain. Produce a structured audit with ranked findings,
              technical recommendations, and an action plan — autonomously.
            </p>

            {/* KPIs */}
            <div className="grid grid-cols-3 gap-2 border-t border-border pt-4">
              {[
                { label: "Pages crawled", value: "2,140", spark: [80, 95, 110, 134, 150, 174] },
                { label: "Findings", value: "38", spark: [45, 42, 40, 39, 38, 38] },
                { label: "High sev", value: "7", spark: [12, 10, 9, 8, 7, 7] },
              ].map((kpi) => (
                <div key={kpi.label} className="flex flex-col gap-1">
                  <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-3)]">
                    {kpi.label}
                  </div>
                  <div className="font-mono tabular-nums text-base text-[var(--text-0)]">
                    {kpi.value}
                  </div>
                  <Sparkline values={kpi.spark} width={50} height={14} />
                </div>
              ))}
            </div>

            <Link
              href="/login"
              className="mt-auto inline-flex h-8 w-fit items-center rounded-[2px] border border-border bg-[var(--bg-3)] px-4 text-[13px] font-medium text-[var(--text-1)] transition-colors hover:bg-[var(--bg-4)] hover:text-[var(--text-0)]"
            >
              Try it &rarr;
            </Link>
          </div>

          {/* CareerOps */}
          <div
            className="flex flex-col gap-4 rounded-[2px] border border-border bg-[var(--bg-2)] p-5"
            style={{ boxShadow: "var(--shadow-1)" }}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] font-medium uppercase tracking-widest text-[var(--text-3)]">
                  Product 02
                </div>
                <div className="mt-0.5 text-base font-semibold text-[var(--text-0)]">
                  CareerOps
                </div>
              </div>
              <Badge variant="info">Beta</Badge>
            </div>

            <p className="text-[13px] leading-[1.55] text-[var(--text-2)]">
              Source matching jobs, tailor your resume, run ATS scoring — all
              without manual effort. Uploads signed-URL PDFs to Supabase Storage.
            </p>

            {/* KPIs */}
            <div className="grid grid-cols-3 gap-2 border-t border-border pt-4">
              {[
                { label: "Jobs sourced", value: "847", spark: [60, 80, 100, 110, 120, 135] },
                { label: "Match avg", value: "74%", spark: [60, 64, 68, 70, 72, 74] },
                { label: "ATS avg", value: "68", spark: [55, 58, 60, 62, 65, 68] },
              ].map((kpi) => (
                <div key={kpi.label} className="flex flex-col gap-1">
                  <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-3)]">
                    {kpi.label}
                  </div>
                  <div className="font-mono tabular-nums text-base text-[var(--text-0)]">
                    {kpi.value}
                  </div>
                  <Sparkline values={kpi.spark} width={50} height={14} />
                </div>
              ))}
            </div>

            <Link
              href="/login"
              className="mt-auto inline-flex h-8 w-fit items-center rounded-[2px] border border-border bg-[var(--bg-3)] px-4 text-[13px] font-medium text-[var(--text-1)] transition-colors hover:bg-[var(--bg-4)] hover:text-[var(--text-0)]"
            >
              Try it &rarr;
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
