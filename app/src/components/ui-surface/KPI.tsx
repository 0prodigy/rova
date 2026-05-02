// KPI — hero number with optional delta + sparkline.
// Sparkline is a tiny inline SVG so we don't pull recharts for the most
// common surface element. Chart.tsx (commit 2) is where recharts lands.
import type { KPIProps } from "./types";

const DELTA_CLASS: Record<NonNullable<KPIProps["deltaDirection"]>, string> = {
  up: "text-[var(--green)]",
  down: "text-[var(--red)]",
  flat: "text-muted-foreground",
};

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const w = 80;
  const h = 24;
  const step = w / (values.length - 1);
  const points = values
    .map((v, i) => `${(i * step).toFixed(2)},${(h - ((v - min) / range) * h).toFixed(2)}`)
    .join(" ");
  return (
    <svg width={w} height={h} aria-hidden style={{ color: "var(--teal)" }}>
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        points={points}
      />
    </svg>
  );
}

export function KPI({ label, value, delta, deltaDirection, sparkline }: KPIProps) {
  return (
    <div className="rounded-[2px] border border-border bg-card p-4">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 flex items-baseline gap-2">
        <div className="font-mono tabular-nums text-2xl font-semibold text-foreground">{value}</div>
        {delta !== undefined ? (
          <div
            className={`text-sm ${
              deltaDirection ? DELTA_CLASS[deltaDirection] : "text-muted-foreground"
            }`}
          >
            {delta}
          </div>
        ) : null}
      </div>
      {sparkline && sparkline.length > 0 ? (
        <div className="mt-2">
          <Sparkline values={sparkline} />
        </div>
      ) : null}
    </div>
  );
}
