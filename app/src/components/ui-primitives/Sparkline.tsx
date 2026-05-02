// Sparkline — inline SVG polyline. No axes, no fill, no labels.
// var(--teal) stroke 1.5px. Pure RSC-safe (no state, no effects).
import * as React from "react";

type Props = {
  values: number[];
  width?: number;
  height?: number;
};

export function Sparkline({ values, width = 40, height = 14 }: Props) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const step = width / (values.length - 1);
  const points = values
    .map(
      (v, i) =>
        `${(i * step).toFixed(2)},${(height - ((v - min) / range) * (height - 2) - 1).toFixed(2)}`,
    )
    .join(" ");
  return (
    <svg
      width={width}
      height={height}
      aria-hidden
      style={{ color: "var(--teal)" }}
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={points}
      />
    </svg>
  );
}
