// ActiveCrawlsPanel — right-rail listing of audits in "running" state.
// Pause button is a stub with "Coming soon" tooltip.
import * as React from "react";
import type { AuditRow } from "@/lib/audits-db";
import { Badge } from "@/components/ui-primitives";

type Props = {
  audits: AuditRow[];
};

function domainFromUrl(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function ActiveCrawlsPanel({ audits }: Props) {
  const running = audits.filter((a) => a.status === "running");
  if (running.length === 0) return null;

  return (
    <div className="bg-card border border-border rounded-[2px] p-3">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground mb-2">
        Active crawls
      </div>
      <ul className="space-y-3">
        {running.map((a) => (
          <li key={a.id} className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="font-mono text-xs text-foreground truncate">
                  {domainFromUrl(a.start_url)}
                </span>
                <Badge variant="live">Running</Badge>
              </div>
              {/* Progress bar — indeterminate while no % available */}
              <div className="h-1 w-full rounded-full bg-[var(--bg-3)] overflow-hidden">
                <div
                  className="h-1 rounded-full bg-[var(--teal)]"
                  style={{
                    width: "40%",
                    animation: "crawl-progress 2s ease-in-out infinite",
                  }}
                />
              </div>
            </div>
            {/* Pause stub */}
            <button
              type="button"
              title="Coming soon"
              disabled
              className="h-7 rounded-[2px] border border-border px-2 text-xs text-muted-foreground opacity-50 cursor-not-allowed"
            >
              Pause
            </button>
          </li>
        ))}
      </ul>
      <style>{`
        @keyframes crawl-progress {
          0%   { width: 20%; }
          50%  { width: 70%; }
          100% { width: 20%; }
        }
      `}</style>
    </div>
  );
}
