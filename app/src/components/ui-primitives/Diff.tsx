// Diff — line-level unified/split diff using inline LCS.
// Added lines: bg-[var(--green)]/10 text-[var(--green)]
// Removed lines: bg-[var(--red)]/10 text-[var(--red)]
// Mono 12px. No npm dep — inline LCS ~25 lines.
import * as React from "react";

type DiffLine =
  | { kind: "equal"; text: string }
  | { kind: "add"; text: string }
  | { kind: "del"; text: string };

type Props = {
  original: string;
  tailored: string;
  mode?: "unified" | "split";
};

// Myers-style LCS on line arrays. Returns edit script.
function lcs(a: string[], b: string[]): DiffLine[] {
  const m = a.length;
  const n = b.length;
  // dp[i][j] = length of LCS of a[0..i-1] and b[0..j-1]
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array(n + 1).fill(0),
  );
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1] + 1
          : Math.max(dp[i - 1][j], dp[i][j - 1]);

  const result: DiffLine[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) {
      result.unshift({ kind: "equal", text: a[i - 1] });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      result.unshift({ kind: "add", text: b[j - 1] });
      j--;
    } else {
      result.unshift({ kind: "del", text: a[i - 1] });
      i--;
    }
  }
  return result;
}

function LineRow({ line, ln }: { line: DiffLine; ln?: number }) {
  const bg =
    line.kind === "add"
      ? "bg-[color-mix(in_srgb,var(--green)_10%,transparent)] text-[var(--green)]"
      : line.kind === "del"
        ? "bg-[color-mix(in_srgb,var(--red)_10%,transparent)] text-[var(--red)] line-through opacity-70"
        : "text-foreground";
  const prefix = line.kind === "add" ? "+" : line.kind === "del" ? "-" : " ";
  return (
    <div className={`flex gap-3 px-2 py-0.5 font-mono text-xs ${bg}`}>
      {ln !== undefined && (
        <span className="w-7 select-none text-right text-muted-foreground opacity-50">
          {ln}
        </span>
      )}
      <span className="w-3 select-none opacity-60">{prefix}</span>
      <span className="flex-1 whitespace-pre-wrap break-words">{line.text}</span>
    </div>
  );
}

export function Diff({ original, tailored, mode = "unified" }: Props) {
  const lines = React.useMemo(() => {
    const a = original.split("\n");
    const b = tailored.split("\n");
    return lcs(a, b);
  }, [original, tailored]);

  if (mode === "split") {
    const origLines = lines.filter((l) => l.kind !== "add");
    const newLines = lines.filter((l) => l.kind !== "del");
    return (
      <div className="grid grid-cols-2 divide-x divide-border overflow-x-auto rounded-[2px] border border-border">
        <div className="min-w-0">
          {origLines.map((l, i) => (
            <LineRow key={i} line={l} ln={i + 1} />
          ))}
        </div>
        <div className="min-w-0">
          {newLines.map((l, i) => (
            <LineRow key={i} line={l} ln={i + 1} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-[2px] border border-border">
      {lines.map((l, i) => (
        <LineRow key={i} line={l} ln={i + 1} />
      ))}
    </div>
  );
}
