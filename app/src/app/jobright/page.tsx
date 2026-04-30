/**
 * Jobright dashboard.
 *
 * Server component — checks whether the user has any resumes; if not,
 * sends them to the onboarding wizard. Otherwise shows a quick-glance
 * dashboard with KPIs, top matches, and follow-ups.
 */
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import JobCard from "./_components/job-card";
import PortalScanButton from "./_components/portal-scan-button";

async function getDigest() {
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

async function getResumes() {
  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";
  const proto = host.startsWith("localhost") ? "http" : "https";
  const r = await fetch(`${proto}://${host}/api/jobright/resumes`, {
    headers: { cookie: h.get("cookie") ?? "" },
    cache: "no-store",
  });
  if (!r.ok) return null;
  return r.json();
}

export default async function JobrightDashboard() {
  const [digest, resumesResp] = await Promise.all([getDigest(), getResumes()]);
  const resumes = resumesResp?.resumes ?? [];

  if (!resumesResp || resumes.length === 0) {
    redirect("/jobright/onboarding");
  }

  const topMatches = digest?.top_matches ?? [];
  const followups = digest?.followups_due_today ?? [];
  const interviews = digest?.interviews_this_week ?? [];

  return (
    <main className="space-y-8" data-testid="jobright-dashboard">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl">Welcome back.</h1>
          <p className="text-[var(--text-2)] text-sm mt-1">
            Here&apos;s your job search at a glance.
          </p>
        </div>
        <PortalScanButton />
      </header>

      <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kpi label="Resumes" value={resumes.length} href="/jobright/settings" />
        <Kpi label="Top matches" value={topMatches.length} href="/jobright/matches" />
        <Kpi label="Follow-ups due" value={followups.length} href="/jobright/applications" />
        <Kpi label="Interviews this week" value={interviews.length} href="/jobright/applications" />
      </section>

      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold">Today&apos;s top matches</h2>
          <Link href="/jobright/matches" className="text-sm text-[var(--teal)] hover:underline">
            See all →
          </Link>
        </div>
        {topMatches.length === 0 ? (
          <p className="text-sm text-[var(--text-3)]">
            No matches yet — kick off a portal scan above to discover roles.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {topMatches.map((m: { id: string }) => (
              <JobCard key={m.id} match={m as Parameters<typeof JobCard>[0]["match"]} />
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">Follow-ups</h2>
        {followups.length === 0 ? (
          <p className="text-sm text-[var(--text-3)]">Nothing due today. Nice.</p>
        ) : (
          <ul className="space-y-2">
            {followups.map((f: { id: string; job_title: string; company: string; status: string }) => (
              <li key={f.id} className="rounded-md border border-white/10 bg-[var(--bg-2)] px-4 py-2 text-sm">
                <strong>{f.job_title}</strong> @ {f.company}
                <span className="ml-2 text-[var(--text-3)] capitalize">{f.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

function Kpi({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link
      href={href}
      className="block rounded-xl border border-white/10 bg-[var(--bg-2)] p-4 hover:border-[var(--teal-dim)]"
    >
      <div className="text-xs uppercase tracking-wider text-[var(--text-3)]">{label}</div>
      <div className="mt-1 font-display text-3xl">{value}</div>
    </Link>
  );
}
