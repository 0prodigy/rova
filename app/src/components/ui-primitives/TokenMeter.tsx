// TokenMeter — inline cost + token count strip.
// font-mono tabular-nums text-xs text-muted-foreground
// Props: costUsd, tokens
import * as React from "react";

type Props = {
  costUsd: number;
  tokens: number;
};

export function TokenMeter({ costUsd, tokens }: Props) {
  const costStr = costUsd < 0.001 ? "<$0.001" : `$${costUsd.toFixed(3)}`;
  const tokStr =
    tokens >= 1000
      ? `${(tokens / 1000).toFixed(1)}k tok`
      : `${tokens} tok`;

  return (
    <span className="font-mono tabular-nums text-xs text-muted-foreground">
      {costStr} · {tokStr}
    </span>
  );
}
