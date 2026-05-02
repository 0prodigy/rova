// MetricGrid — wrapper grid + MetricTile for KPI dashboards.
// bg-card border border-border rounded-[2px] p-3, mono value, delta chip.
import * as React from "react";
import { Sparkline } from "./Sparkline";

type DeltaDir = "up" | "down" | "flat";

type MetricTileProps = {
  label: string;
  value: string | number;
  delta?: string;
  deltaDir?: DeltaDir;
  sparkline?: number[];
};

type MetricGridProps = {
  columns?: number;
  children: React.ReactNode;
};

export function MetricTile({ label, value, delta, deltaDir, sparkline }: MetricTileProps) {
  const deltaClass =
    deltaDir === "up"
      ? "text-[var(--green)]"
      : deltaDir === "down"
        ? "text-[var(--red)]"
        : "text-muted-foreground";

  return (
    <div className="bg-card border border-border rounded-[2px] p-3">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="font-mono tabular-nums text-xl text-foreground">
          {value}
        </span>
        {delta !== undefined && (
          <span className={`text-xs font-medium ${deltaClass}`}>{delta}</span>
        )}
      </div>
      {sparkline && sparkline.length > 0 && (
        <div className="mt-2">
          <Sparkline values={sparkline} width={60} height={16} />
        </div>
      )}
    </div>
  );
}

export function MetricGrid({ columns = 4, children }: MetricGridProps) {
  return (
    <div
      className="grid gap-3"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {children}
    </div>
  );
}
