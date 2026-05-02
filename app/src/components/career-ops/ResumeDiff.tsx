// ResumeDiff — wraps the Diff primitive from ui-primitives.
// Shows original resume text (from parsed_json fallback) vs tailored resume_md.
// If no tailored version exists, shows a CTA stub.
"use client";
import * as React from "react";
import { Diff } from "@/components/ui-primitives";

type Props = {
  originalText: string | null;
  tailoredText: string | null;
};

export function ResumeDiff({ originalText, tailoredText }: Props) {
  const [mode, setMode] = React.useState<"unified" | "split">("split");

  if (!tailoredText) {
    return (
      <div className="rounded-[2px] border border-dashed border-border p-6 text-center">
        <div className="text-sm font-semibold text-foreground">
          No tailored version yet
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Re-run CareerOps with top_n &gt; 0 to generate a tailored resume for
          this job.
        </p>
        {/* Tailor Now — stub; full wiring is a P1 follow-up */}
        <button
          type="button"
          className="mt-3 inline-flex items-center rounded-[2px] bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90"
          disabled
          title="Coming soon — re-run with top_n > 0"
        >
          Tailor now
        </button>
      </div>
    );
  }

  const original = originalText ?? "(original resume text not available)";

  return (
    <div className="space-y-2">
      {/* mode toggle */}
      <div className="flex gap-1.5">
        {(["split", "unified"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={[
              "rounded-[2px] border px-2 py-0.5 text-xs font-medium transition-colors",
              mode === m
                ? "border-border bg-[var(--bg-3)] text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            ].join(" ")}
          >
            {m}
          </button>
        ))}
      </div>
      <Diff original={original} tailored={tailoredText} mode={mode} />
    </div>
  );
}
