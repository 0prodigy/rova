"use client";

/**
 * Match detail. Action buttons each fire a goal on /api/goals/start with the
 * appropriate prompt + required_values. Drafts/results land in the
 * action-card stream (separate page); this page just kicks them off.
 */
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import MatchScoreBar from "../../_components/match-score-bar";
import type { JobMatch } from "@/lib/jobright-mock";

export default function MatchDetailPage() {
  const params = useParams<{ jobId: string }>();
  const [match, setMatch] = useState<JobMatch | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!params?.jobId) return;
    fetch(`/api/jobright/matches/${params.jobId}`)
      .then((r) => r.json())
      .then((j) => setMatch(j.match));
  }, [params?.jobId]);

  async function fireGoal(kind: string, prompt: string) {
    if (!match) return;
    setBusy(kind);
    setToast(null);
    try {
      const r = await fetch("/api/goals/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal_kind: "career",
          goal_prompt: prompt,
          required_values: {
            action: kind,
            job_id: match.id,
            job_title: match.title,
            company: match.company,
            jd_text: match.jd,
            location: match.location,
          },
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (j?.run_id) {
        setToast(`Started — run ${j.run_id.slice(0, 8)}…`);
      } else {
        setToast("Queued (backend offline).");
      }
    } catch {
      setToast("Network error — try again.");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!match) return;
    setBusy("save");
    await fetch("/api/jobright/applications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        job_title: match.title,
        company: match.company,
        status: "saved",
      }),
    });
    setToast("Saved to tracker.");
    setBusy(null);
  }

  async function track() {
    if (!match) return;
    setBusy("track");
    await fetch("/api/jobright/applications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        job_title: match.title,
        company: match.company,
        status: "applied",
      }),
    });
    setToast("Tracking application.");
    setBusy(null);
  }

  if (!match) return <p className="text-sm text-[var(--text-2)]">Loading…</p>;

  return (
    <main className="space-y-6" data-testid="match-detail">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl">{match.title}</h1>
          <p className="text-sm text-[var(--text-2)]">
            {match.company} · {match.location}
          </p>
        </div>
        <MatchScoreBar score={match.match_score} />
      </header>

      <section className="grid gap-3 md:grid-cols-3">
        <Card label="Salary">
          ${Math.round(match.salary_min / 1000)}k – $
          {Math.round(match.salary_max / 1000)}k
        </Card>
        <Card label="Mode">
          <span className="capitalize">{match.remote}</span>
        </Card>
        <Card label="Level">
          <span className="capitalize">{match.level}</span>
        </Card>
      </section>

      <section className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-5">
        <h2 className="text-lg font-semibold mb-2">Job description</h2>
        <p className="text-sm text-[var(--text-1)] whitespace-pre-wrap">{match.jd}</p>
      </section>

      <section className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-5">
        <h2 className="text-lg font-semibold mb-3">Match breakdown</h2>
        <ul className="space-y-2">
          {match.skills.map((s) => (
            <li key={s.name} className="flex items-center justify-between text-sm">
              <span>{s.name}</span>
              {s.have ? (
                <span className="text-[var(--teal)]">✓ have</span>
              ) : (
                <span className="text-[var(--amber)]">missing</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="grid gap-3 md:grid-cols-2">
        <ActionBtn
          label="Tailor my resume for this"
          subtitle="Run a goal that rewrites your primary resume against this JD."
          loading={busy === "tailor"}
          onClick={() =>
            fireGoal(
              "tailor_resume",
              `Tailor my primary resume to maximize match against this JD: ${match.title} at ${match.company}.`,
            )
          }
        />
        <ActionBtn
          label="Generate cover letter"
          subtitle="Drafts a tailored cover letter; result drops in cards."
          loading={busy === "cover"}
          onClick={() =>
            fireGoal(
              "cover_letter",
              `Write me a cover letter for ${match.title} at ${match.company}.`,
            )
          }
        />
        <ActionBtn
          label="Find connections at this company"
          subtitle="Looks up alumni / 2nd-degree contacts."
          loading={busy === "connections"}
          onClick={() =>
            fireGoal(
              "find_connections",
              `Find alumni and 2nd-degree connections at ${match.company} who could refer me.`,
            )
          }
        />
        <ActionBtn
          label="Save"
          subtitle="Add to tracker (status = saved)."
          loading={busy === "save"}
          onClick={save}
        />
        <ActionBtn
          label="Track this application"
          subtitle="Add to tracker (status = applied)."
          loading={busy === "track"}
          onClick={track}
        />
        <ActionBtn
          label="Auto-apply (coming soon)"
          subtitle="Form-filler runs end-to-end. Disabled in v1."
          disabled
          onClick={() => {}}
        />
      </section>

      {toast && (
        <div className="fixed bottom-4 right-4 rounded-md border border-[var(--teal-dim)] bg-[var(--bg-2)] px-4 py-2 text-sm text-[var(--teal)]">
          {toast}
        </div>
      )}
    </main>
  );
}

function Card({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-4">
      <div className="text-xs uppercase tracking-wider text-[var(--text-3)]">{label}</div>
      <div className="mt-1 text-base">{children}</div>
    </div>
  );
}

function ActionBtn({
  label,
  subtitle,
  onClick,
  loading,
  disabled,
}: {
  label: string;
  subtitle: string;
  onClick: () => void;
  loading?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={loading || disabled}
      className="text-left rounded-xl border border-white/10 bg-[var(--bg-2)] p-4 hover:border-[var(--teal-dim)] disabled:opacity-50 disabled:hover:border-white/10"
    >
      <div className="flex items-center justify-between">
        <span className="font-medium text-[var(--text-0)]">{label}</span>
        {loading && <span className="text-xs text-[var(--teal)]">running…</span>}
      </div>
      <p className="mt-1 text-xs text-[var(--text-2)]">{subtitle}</p>
    </button>
  );
}
