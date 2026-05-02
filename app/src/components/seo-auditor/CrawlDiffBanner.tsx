// CrawlDiffBanner — shows diff between current and previous audit for same domain.
// Hidden when previousAudit is null (first run).
import * as React from "react";

type Props = {
  newCount: number;
  resolvedCount: number;
  regressedCount: number;
  onFilterNew?: () => void;
  onFilterResolved?: () => void;
  onFilterRegressed?: () => void;
};

export function CrawlDiffBanner({
  newCount,
  resolvedCount,
  regressedCount,
  onFilterNew,
  onFilterResolved,
  onFilterRegressed,
}: Props) {
  const hasChanges = newCount > 0 || resolvedCount > 0 || regressedCount > 0;
  if (!hasChanges) return null;

  return (
    <div
      className="flex items-center gap-3 rounded-[2px] border border-border bg-[var(--bg-1)] px-3 py-2 text-xs"
      role="status"
    >
      <span className="text-muted-foreground font-medium">Since last run:</span>
      {newCount > 0 && (
        <button
          type="button"
          onClick={onFilterNew}
          className="rounded-[2px] border border-[var(--red)]/40 bg-[color-mix(in_srgb,var(--red)_10%,transparent)] px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-[var(--red)] hover:opacity-80"
        >
          +{newCount} new
        </button>
      )}
      {resolvedCount > 0 && (
        <button
          type="button"
          onClick={onFilterResolved}
          className="rounded-[2px] border border-[var(--green)]/40 bg-[color-mix(in_srgb,var(--green)_10%,transparent)] px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-[var(--green)] hover:opacity-80"
        >
          {resolvedCount} resolved
        </button>
      )}
      {regressedCount > 0 && (
        <button
          type="button"
          onClick={onFilterRegressed}
          className="rounded-[2px] border border-[var(--amber)]/40 bg-[color-mix(in_srgb,var(--amber)_10%,transparent)] px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-[var(--amber)] hover:opacity-80"
        >
          {regressedCount} regressed
        </button>
      )}
    </div>
  );
}
