// Phase 1 Slice 1c — /career-ops plain UI.
//
// Single-page form: PDF upload + goal + keywords. POSTs to
// /api/career-ops/run (synchronous handler, see route.ts), renders the
// returned SUMMARY + per-source counts.
//
// No design system, no auth — single-tenant, plain HTML. Phase 2 picks
// up real UI work; Phase 1 is engine-completeness.
"use client";

import { useState } from "react";

type RunResult = {
  career_ops_run_id: string;
  agent_run_id: string;
  matches_found: number;
  matches_with_ats_ge_80: number;
  tailored_count: number;
  ats_count: number;
  jobs: { jobs_count: number; per_source: Record<string, number> };
};

export default function CareerOpsPage() {
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<RunResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [logTail, setLogTail] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitting(true);
    setResult(null);
    setError(null);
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
        setResult(data.run as RunResult);
        if (data.log_tail) setLogTail(data.log_tail);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="max-w-3xl mx-auto p-6 text-sm">
      <h1 className="text-2xl font-semibold mb-2 text-foreground">CareerOps</h1>
      <p className="text-muted-foreground mb-4">
        Upload a resume PDF and a goal. We crawl jobs, score the match,
        tailor the resume, and ATS-score the result.
      </p>

      <form
        onSubmit={onSubmit}
        className="space-y-3 border border-border rounded-[2px] p-4 bg-card"
      >
        <div>
          <label className="block font-medium text-foreground">Resume (PDF)</label>
          <input
            type="file"
            name="resume"
            accept="application/pdf"
            required
            className="block mt-1"
          />
        </div>
        <div>
          <label className="block font-medium text-foreground">Goal</label>
          <input
            type="text"
            name="goal"
            required
            placeholder="AI/Full-stack engineer in India, find 10 matches with ATS>=80"
            className="w-full border border-border rounded-[2px] bg-[var(--bg-4)] p-2 mt-1 text-foreground placeholder:text-muted-foreground"
          />
        </div>
        <div>
          <label className="block font-medium text-foreground">Keywords (comma-separated)</label>
          <input
            type="text"
            name="keywords"
            placeholder="AI, full-stack, engineer"
            className="w-full border border-border rounded-[2px] bg-[var(--bg-4)] p-2 mt-1 text-foreground placeholder:text-muted-foreground"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-foreground">Location (optional)</label>
            <input
              type="text"
              name="location"
              placeholder="India"
              className="w-full border border-border rounded-[2px] bg-[var(--bg-4)] p-2 mt-1 text-foreground placeholder:text-muted-foreground"
            />
          </div>
          <div>
            <label className="block font-medium text-foreground">Sources (optional)</label>
            <input
              type="text"
              name="sources"
              placeholder="greenhouse,url_paste"
              className="w-full border border-border rounded-[2px] bg-[var(--bg-4)] p-2 mt-1 text-foreground placeholder:text-muted-foreground"
            />
          </div>
        </div>
        <div>
          <label className="block font-medium text-foreground">
            URL paste list (optional, newline or comma-separated)
          </label>
          <textarea
            name="raw_url"
            rows={3}
            placeholder="https://jobs.example.com/posting-1\nhttps://jobs.example.com/posting-2"
            className="w-full border border-border rounded-[2px] bg-[var(--bg-4)] p-2 mt-1 font-mono text-foreground placeholder:text-muted-foreground"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block font-medium text-foreground">Max jobs</label>
            <input
              type="number"
              name="max_jobs"
              defaultValue={10}
              min={1}
              max={50}
              className="w-full border border-border rounded-[2px] bg-[var(--bg-4)] p-2 mt-1 text-foreground"
            />
          </div>
          <div>
            <label className="block font-medium text-foreground">Top-N to tailor</label>
            <input
              type="number"
              name="top_n"
              defaultValue={3}
              min={0}
              max={10}
              className="w-full border border-border rounded-[2px] bg-[var(--bg-4)] p-2 mt-1 text-foreground"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2 bg-primary text-primary-foreground rounded-[2px] disabled:opacity-50"
        >
          {submitting ? "Running… (may take a few minutes)" : "Run"}
        </button>
      </form>

      {error && (
        <div className="mt-6 border border-[var(--red)]/40 bg-[var(--bg-2)] p-3 rounded-[2px]">
          <div className="font-semibold text-[var(--red)]">Error</div>
          <div className="text-[var(--red)]">{error}</div>
        </div>
      )}

      {result && (
        <div className="mt-6 border border-[var(--green)]/40 bg-[var(--bg-2)] p-3 rounded-[2px]">
          <div className="font-semibold text-[var(--green)] mb-2">Run summary</div>
          <table className="text-xs w-full">
            <tbody>
              <tr>
                <td className="py-1 pr-3 text-muted-foreground">career_ops_run_id</td>
                <td className="font-mono break-all text-foreground">
                  {result.career_ops_run_id}
                </td>
              </tr>
              <tr>
                <td className="py-1 pr-3 text-muted-foreground">agent_run_id</td>
                <td className="font-mono break-all text-foreground">{result.agent_run_id}</td>
              </tr>
              <tr>
                <td className="py-1 pr-3 text-muted-foreground">matches_found</td>
                <td className="text-foreground">{result.matches_found}</td>
              </tr>
              <tr>
                <td className="py-1 pr-3 text-muted-foreground">
                  matches_with_ats_ge_80
                </td>
                <td className="text-foreground">{result.matches_with_ats_ge_80}</td>
              </tr>
              <tr>
                <td className="py-1 pr-3 text-muted-foreground">tailored_count</td>
                <td className="text-foreground">{result.tailored_count}</td>
              </tr>
              <tr>
                <td className="py-1 pr-3 text-muted-foreground">ats_count</td>
                <td className="text-foreground">{result.ats_count}</td>
              </tr>
              <tr>
                <td className="py-1 pr-3 text-muted-foreground align-top">
                  jobs.per_source
                </td>
                <td>
                  <table className="text-xs">
                    <tbody>
                      {Object.entries(result.jobs.per_source).map(([k, v]) => (
                        <tr key={k}>
                          <td className="pr-3 font-mono text-foreground">{k}</td>
                          <td className="text-foreground">{v}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {logTail && (
        <details className="mt-4">
          <summary className="cursor-pointer text-muted-foreground">
            Runner stdout (tail)
          </summary>
          <pre className="text-xs whitespace-pre-wrap bg-[var(--bg-2)] border border-border p-2 mt-1 rounded-[2px] text-foreground">
            {logTail}
          </pre>
        </details>
      )}
    </main>
  );
}
