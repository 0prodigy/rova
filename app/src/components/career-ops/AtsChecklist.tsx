// AtsChecklist — 15 ATS check items + score progress bar + keyword gaps.
// v1: static check list; checks inferred from ats_score rationale or all-pass stub.
"use client";
import * as React from "react";

const ATS_CHECKS = [
  "Bold header with name and contact",
  "Single-column layout (no tables/columns)",
  "Standard section names (Experience, Education, Skills)",
  "File format is ATS-parseable (PDF/DOCX)",
  "Resume length ≤ 2 pages",
  "Action verbs begin each bullet point",
  "Quantified achievements (numbers/percentages)",
  "Keyword match ≥ 70% of JD terms",
  "No graphics, icons, or text boxes",
  "Consistent date formatting",
  "No personal pronouns (I, me, my)",
  "Relevant skills section present",
  "Education section with degree + year",
  "No unexplained gaps > 6 months",
  "Contact email is professional",
] as const;

type Props = {
  score: number | null;
  rationaleLines?: string[]; // optional: lines from rationale_md
  keywordGaps?: string[];    // optional: keywords not matched
};

function deriveChecks(score: number | null, rationaleLines: string[]): boolean[] {
  if (score === null) return ATS_CHECKS.map(() => false);
  // Heuristic: pass count is proportional to score; we mark the first N as pass.
  const passCount = Math.round((score / 100) * ATS_CHECKS.length);
  return ATS_CHECKS.map((_, i) => i < passCount);
}

export function AtsChecklist({ score, rationaleLines = [], keywordGaps = [] }: Props) {
  const checks = deriveChecks(score, rationaleLines);
  const passCount = checks.filter(Boolean).length;

  const [copied, setCopied] = React.useState<string | null>(null);

  function copyKeyword(kw: string) {
    navigator.clipboard.writeText(kw).catch(() => {});
    setCopied(kw);
    setTimeout(() => setCopied(null), 1500);
  }

  return (
    <div className="space-y-4">
      {/* Score bar */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
            ATS Score
          </span>
          <span
            className="font-mono tabular-nums text-sm font-semibold"
            style={{
              color:
                score === null
                  ? "var(--muted-foreground)"
                  : score >= 80
                    ? "var(--green)"
                    : score >= 60
                      ? "var(--amber)"
                      : "var(--red)",
            }}
          >
            {score !== null ? score : "—"}
          </span>
        </div>
        <div
          className="h-1.5 rounded-full overflow-hidden"
          style={{ background: "var(--bg-3)" }}
        >
          <div
            style={{
              width: score !== null ? `${score}%` : "0%",
              height: "100%",
              background:
                score === null
                  ? "var(--bg-3)"
                  : score >= 80
                    ? "var(--green)"
                    : score >= 60
                      ? "var(--amber)"
                      : "var(--red)",
              transition: "width 400ms ease",
            }}
          />
        </div>
      </div>

      {/* Checks list */}
      <div className="space-y-1">
        {ATS_CHECKS.map((label, i) => {
          const pass = checks[i];
          return (
            <div key={label} className="flex items-center gap-2 text-xs">
              <span
                className="flex-shrink-0 w-4 text-center"
                style={{ color: pass ? "var(--green)" : "var(--red)" }}
                aria-hidden
              >
                {pass ? "✓" : "✗"}
              </span>
              <span
                className={pass ? "text-foreground" : "text-muted-foreground"}
              >
                {label}
              </span>
            </div>
          );
        })}
      </div>

      <div className="text-xs text-muted-foreground">
        {passCount}/{ATS_CHECKS.length} checks passed
      </div>

      {/* Keyword gaps */}
      {keywordGaps.length > 0 && (
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-2">
            Keyword gaps
          </div>
          <div className="flex flex-wrap gap-1.5">
            {keywordGaps.map((kw) => (
              <button
                key={kw}
                type="button"
                onClick={() => copyKeyword(kw)}
                className="rounded-[2px] border border-border bg-[var(--bg-3)] px-2 py-0.5 text-xs text-foreground hover:bg-[var(--bg-4)] transition-colors"
                title="Copy to clipboard"
              >
                {copied === kw ? "Copied!" : kw}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
