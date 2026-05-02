"use client";
// IssueDrawer — right-side panel for a single finding.
// Two tabs: "Why this matters" + "How to fix".
// Pulls from finding.recommendation; gracefully handles missing LLM text.
import * as React from "react";
import { Drawer } from "@/components/ui-primitives";
import type { FindingRow } from "@/lib/audits-db";
import { SeverityChip } from "./SeverityChip";

type Tab = "why" | "how";

type Props = {
  finding: FindingRow | null;
  onClose: () => void;
};

export function IssueDrawer({ finding, onClose }: Props) {
  const [tab, setTab] = React.useState<Tab>("why");
  const open = finding !== null;

  // Reset tab when a new finding opens
  React.useEffect(() => {
    if (open) setTab("why");
  }, [finding?.id, open]);

  return (
    <Drawer open={open} onClose={onClose}>
      {finding && (
        <div className="flex flex-col h-full">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 p-4 border-b border-border">
            <div className="flex-1 min-w-0">
              <div className="mb-1">
                <SeverityChip severity={finding.severity} />
              </div>
              <div className="text-sm font-medium text-foreground leading-snug">
                {finding.finding}
              </div>
              <div className="mt-1 text-[11px] font-mono text-muted-foreground uppercase tracking-wide">
                {finding.category}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="shrink-0 text-muted-foreground hover:text-foreground transition-colors p-1"
            >
              ✕
            </button>
          </div>

          {/* Tabs */}
          <div className="flex border-b border-border">
            {(["why", "how"] as Tab[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={[
                  "flex-1 py-2 text-xs font-medium uppercase tracking-wide transition-colors",
                  tab === t
                    ? "border-b-2 border-[var(--teal)] text-[var(--teal)]"
                    : "text-muted-foreground hover:text-foreground border-b-2 border-transparent",
                ].join(" ")}
              >
                {t === "why" ? "Why this matters" : "How to fix"}
              </button>
            ))}
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-4">
            {tab === "why" ? (
              <WhyTab finding={finding} />
            ) : (
              <HowTab finding={finding} />
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}

function WhyTab({ finding }: { finding: FindingRow }) {
  // Use finding text as the "why" explanation.
  // In a future iteration, LLM-generated context would live here.
  if (!finding.finding) {
    return <EmptyExplain />;
  }
  return (
    <div className="space-y-3 text-sm">
      <p className="text-foreground leading-relaxed">{finding.finding}</p>
      <div className="border-t border-border pt-3">
        <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
          Category
        </div>
        <p className="text-sm text-foreground">{finding.category}</p>
      </div>
      <div className="border-t border-border pt-3">
        <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
          Severity
        </div>
        <SeverityChip severity={finding.severity} />
      </div>
    </div>
  );
}

function HowTab({ finding }: { finding: FindingRow }) {
  if (!finding.recommendation) {
    return <EmptyExplain />;
  }
  return (
    <div className="space-y-3 text-sm">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-1">
        Recommendation
      </div>
      <p className="text-foreground leading-relaxed">{finding.recommendation}</p>
    </div>
  );
}

function EmptyExplain() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
      <div className="border border-dashed border-border rounded-[2px] p-6">
        <div className="text-sm text-muted-foreground mb-3">
          No explanation available yet.
        </div>
        <button
          type="button"
          disabled
          title="Coming soon"
          className="h-7 rounded-[2px] border border-border px-3 text-xs text-muted-foreground opacity-50 cursor-not-allowed"
        >
          Run agent → Explain
        </button>
      </div>
    </div>
  );
}
