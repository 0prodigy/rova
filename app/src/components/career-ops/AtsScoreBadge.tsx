// AtsScoreBadge — color-coded numeric ATS score.
// green ≥80, amber 60-79, red <60, muted if null.
import * as React from "react";

type Props = {
  score: number | null;
};

export function AtsScoreBadge({ score }: Props) {
  if (score === null) {
    return (
      <span className="font-mono tabular-nums text-xs text-muted-foreground">
        —
      </span>
    );
  }
  const clamped = Math.max(0, Math.min(100, score));
  const color =
    clamped >= 80
      ? "var(--green)"
      : clamped >= 60
        ? "var(--amber)"
        : "var(--red)";

  return (
    <span
      className="font-mono tabular-nums text-xs font-semibold"
      style={{ color }}
    >
      {clamped}
    </span>
  );
}
