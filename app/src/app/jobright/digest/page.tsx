import { headers } from "next/headers";
import JobCard from "../_components/job-card";
import type { JobMatch } from "@/lib/jobright-mock";

async function loadDigest() {
  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";
  const proto = host.startsWith("localhost") ? "http" : "https";
  const r = await fetch(`${proto}://${host}/api/jobright/digest`, {
    headers: { cookie: h.get("cookie") ?? "" },
    cache: "no-store",
  });
  if (!r.ok) return null;
  return r.json();
}

export const metadata = { title: "Digest — Jobright" };

export default async function DigestPage() {
  const d = await loadDigest();
  const top: JobMatch[] = d?.top_matches ?? [];
  const followups = d?.followups_due_today ?? [];
  const interviews = d?.interviews_this_week ?? [];

  return (
    <main className="space-y-8" data-testid="digest-page">
      <header>
        <h1 className="font-display text-3xl">Daily digest</h1>
        <p className="text-sm text-[var(--text-2)]">
          Updated {new Date().toLocaleString()}.
        </p>
      </header>

      <section>
        <h2 className="text-lg font-semibold mb-3">Today&apos;s top 5 matches</h2>
        {top.length === 0 ? (
          <p className="text-sm text-[var(--text-3)]">
            No matches yet — upload your resume on{" "}
            <a href="/jobright/onboarding" className="text-[var(--teal)] hover:underline">
              /jobright/onboarding
            </a>
            .
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {top.slice(0, 5).map((m) => (
              <JobCard key={m.id} match={m} />
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">Follow-ups due today</h2>
        {followups.length === 0 ? (
          <p className="text-sm text-[var(--text-3)]">All clear.</p>
        ) : (
          <ul className="space-y-2">
            {followups.map((f: { id: string; job_title: string; company: string; status: string }) => (
              <li key={f.id} className="rounded-md border border-white/10 bg-[var(--bg-2)] px-4 py-2 text-sm">
                <strong>{f.job_title}</strong> @ {f.company} ·{" "}
                <span className="capitalize text-[var(--text-3)]">{f.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">Interviews this week</h2>
        {interviews.length === 0 ? (
          <p className="text-sm text-[var(--text-3)]">No interviews scheduled.</p>
        ) : (
          <ul className="space-y-2">
            {interviews.map((i: { id: string; job_title: string; company: string }) => (
              <li key={i.id} className="rounded-md border border-white/10 bg-[var(--bg-2)] px-4 py-2 text-sm">
                <strong>{i.job_title}</strong> @ {i.company}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
