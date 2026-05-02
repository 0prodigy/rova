// RunNewJobBar — collapsed-by-default form that POSTs to /api/career-ops/run.
// Expand-on-click. On success: calls onComplete() so the parent can
// refresh the pipeline table (router.refresh()).
"use client";
import * as React from "react";
import { useRouter } from "next/navigation";

type Props = {
  onComplete?: () => void;
};

export function RunNewJobBar({ onComplete }: Props) {
  const router = useRouter();
  const [expanded, setExpanded] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState(false);
  const [logTail, setLogTail] = React.useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccess(false);
    setLogTail(null);

    const fd = new FormData(e.currentTarget);
    try {
      const resp = await fetch("/api/career-ops/run", {
        method: "POST",
        body: fd,
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error ?? `HTTP ${resp.status}`);
        if (data.stdout_tail) setLogTail(data.stdout_tail);
        else if (data.stderr_tail) setLogTail(data.stderr_tail);
      } else {
        setSuccess(true);
        if (data.log_tail) setLogTail(data.log_tail);
        setExpanded(false);
        router.refresh();
        onComplete?.();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="border border-border rounded-[2px] bg-card">
      {/* Toggle bar */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-2.5 text-sm font-medium text-foreground hover:bg-[var(--bg-3)] transition-colors rounded-[2px]"
      >
        <span>+ New run</span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          className={`transition-transform ${expanded ? "rotate-180" : ""}`}
        >
          <polyline points="2,4 7,10 12,4" />
        </svg>
      </button>

      {expanded && (
        <form
          onSubmit={onSubmit}
          className="space-y-3 border-t border-border p-4"
        >
          {/* Resume upload */}
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              Resume (PDF)
            </label>
            <input
              type="file"
              name="resume"
              accept="application/pdf"
              required
              className="block text-sm text-foreground"
            />
          </div>

          {/* Goal */}
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              Goal
            </label>
            <input
              type="text"
              name="goal"
              required
              placeholder="AI/Full-stack engineer in India, find 10 matches with ATS>=80"
              className="h-8 w-full rounded-[2px] border border-border bg-[var(--bg-2)] px-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          {/* Keywords */}
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              Keywords (comma-separated)
            </label>
            <input
              type="text"
              name="keywords"
              placeholder="AI, full-stack, engineer"
              className="h-8 w-full rounded-[2px] border border-border bg-[var(--bg-2)] px-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Location
              </label>
              <input
                type="text"
                name="location"
                placeholder="India"
                className="h-8 w-full rounded-[2px] border border-border bg-[var(--bg-2)] px-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Sources
              </label>
              <input
                type="text"
                name="sources"
                placeholder="greenhouse,url_paste"
                className="h-8 w-full rounded-[2px] border border-border bg-[var(--bg-2)] px-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>

          {/* URL paste list */}
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              URL paste list (optional)
            </label>
            <textarea
              name="raw_url"
              rows={2}
              placeholder="https://jobs.example.com/posting-1&#10;https://jobs.example.com/posting-2"
              className="w-full rounded-[2px] border border-border bg-[var(--bg-2)] px-2 py-1.5 font-mono text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Max jobs
              </label>
              <input
                type="number"
                name="max_jobs"
                defaultValue={10}
                min={1}
                max={50}
                className="h-8 w-full rounded-[2px] border border-border bg-[var(--bg-2)] px-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Top-N to tailor
              </label>
              <input
                type="number"
                name="top_n"
                defaultValue={3}
                min={0}
                max={10}
                className="h-8 w-full rounded-[2px] border border-border bg-[var(--bg-2)] px-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-[2px] bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              {submitting ? "Running… (may take a few minutes)" : "Run"}
            </button>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
          </div>

          {error && (
            <div className="rounded-[2px] border border-[var(--red)]/40 bg-[var(--bg-2)] p-3">
              <div className="text-xs font-semibold text-[var(--red)]">Error</div>
              <div className="text-xs text-[var(--red)]">{error}</div>
              {logTail && (
                <pre className="mt-1 text-xs whitespace-pre-wrap text-muted-foreground">
                  {logTail}
                </pre>
              )}
            </div>
          )}

          {success && (
            <div className="rounded-[2px] border border-[var(--green)]/40 bg-[var(--bg-2)] p-2 text-xs text-[var(--green)]">
              Run complete. Table refreshed.
            </div>
          )}
        </form>
      )}
    </div>
  );
}
