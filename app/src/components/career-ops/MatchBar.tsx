// MatchBar — horizontal progress bar 60-80px wide.
// green ≥80, amber 60-79, red <60. No external deps.
import * as React from "react";

type Props = {
  score: number; // 0–100
};

export function MatchBar({ score }: Props) {
  const clamped = Math.max(0, Math.min(100, score));
  const color =
    clamped >= 80
      ? "var(--green)"
      : clamped >= 60
        ? "var(--amber)"
        : "var(--red)";

  return (
    <div className="flex items-center gap-1.5">
      <div
        className="h-1.5 rounded-full overflow-hidden"
        style={{ width: 72, background: "var(--bg-3)" }}
      >
        <div
          style={{
            width: `${clamped}%`,
            height: "100%",
            background: color,
            transition: "width 300ms ease",
          }}
        />
      </div>
      <span
        className="font-mono tabular-nums text-xs font-medium"
        style={{ color, minWidth: 30 }}
      >
        {clamped}%
      </span>
    </div>
  );
}
