// ThematicGrid — 4×2 cards grouped by issue category.
// Mini-gauge per category via a simple bar. Dimmed when 0 findings.
import * as React from "react";
import type { FindingRow } from "@/lib/audits-db";

const CATEGORIES = [
  "Crawlability",
  "Indexability",
  "OnPage",
  "Performance",
  "Schema",
  "Security",
  "Internationalization",
  "Internal Linking",
] as const;

type Props = {
  findings: FindingRow[];
};

function countForCategory(findings: FindingRow[], category: string): number {
  const lc = category.toLowerCase().replace(/\s+/g, "");
  return findings.filter((f) =>
    f.category.toLowerCase().replace(/\s+/g, "").includes(lc),
  ).length;
}

function maxCount(findings: FindingRow[]): number {
  const counts = CATEGORIES.map((c) => countForCategory(findings, c));
  return Math.max(...counts, 1);
}

export function ThematicGrid({ findings }: Props) {
  const max = maxCount(findings);

  return (
    <div className="grid grid-cols-4 gap-3">
      {CATEGORIES.map((cat) => {
        const count = countForCategory(findings, cat);
        const pct = Math.round((count / max) * 100);
        const dimmed = count === 0;

        return (
          <div
            key={cat}
            className={[
              "bg-card border border-border rounded-[2px] p-3",
              dimmed ? "opacity-40" : "",
            ].join(" ")}
          >
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
              {cat}
            </div>
            <div className="font-mono tabular-nums text-lg text-foreground mb-2">
              {count}
            </div>
            {/* Mini bar gauge */}
            <div className="h-1 w-full rounded-full bg-[var(--bg-3)] overflow-hidden">
              <div
                className="h-1 rounded-full bg-[var(--teal)]"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
