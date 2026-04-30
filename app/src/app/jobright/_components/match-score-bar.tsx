/**
 * Linear-style match score bar.
 */
export default function MatchScoreBar({
  score,
  label = true,
}: {
  score: number;
  label?: boolean;
}) {
  const color =
    score >= 85 ? "var(--teal)" :
    score >= 70 ? "var(--green)" :
    score >= 55 ? "var(--amber)" : "var(--red)";
  return (
    <div
      className="flex items-center gap-2 text-xs"
      role="progressbar"
      aria-label={`Match score: ${score} of 100`}
      aria-valuenow={score}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="relative h-1.5 w-24 overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full"
          style={{ width: `${Math.max(2, Math.min(100, score))}%`, background: color }}
        />
      </div>
      {label && (
        <span className="font-mono text-[var(--text-2)] tabular-nums">
          {score}
        </span>
      )}
    </div>
  );
}
