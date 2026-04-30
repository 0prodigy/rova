/**
 * Creator dashboard. Server component — checks if the user has a brand voice
 * profile; if not, redirects to onboarding. Otherwise shows KPI tiles, recent
 * drafts, scheduled posts, and collab pipeline.
 */
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";

async function fetchJson(path: string) {
  const h = await headers();
  const host = h.get("host") ?? "localhost:3000";
  const proto = host.startsWith("localhost") ? "http" : "https";
  const r = await fetch(`${proto}://${host}${path}`, {
    headers: { cookie: h.get("cookie") ?? "" },
    cache: "no-store",
  });
  if (!r.ok) return null;
  return r.json();
}

interface Post {
  id: string;
  platform: string;
  body: string;
  status: string;
  scheduled_for: string | null;
  updated_at: string;
}

interface Collab {
  id: string;
  brand_name: string;
  pitch_status: string;
}

export default async function CreatorDashboard() {
  const [voiceResp, postsResp, collabsResp] = await Promise.all([
    fetchJson("/api/creator/voice"),
    fetchJson("/api/creator/posts"),
    fetchJson("/api/creator/collabs"),
  ]);

  const voices = voiceResp?.profiles ?? [];
  if (!voiceResp || voices.length === 0) {
    redirect("/creator/onboarding");
  }

  const posts: Post[] = postsResp?.posts ?? [];
  const drafts = posts.filter((p) => p.status === "draft");
  const scheduled = posts.filter((p) => p.status === "scheduled");
  const posted = posts.filter((p) => p.status === "posted");
  const collabs: Collab[] = collabsResp?.collabs ?? [];
  const openCollabs = collabs.filter(
    (c) => !["closed_won", "closed_lost"].includes(c.pitch_status),
  );

  return (
    <main className="space-y-8" data-testid="creator-dashboard">
      <header>
        <h1 className="font-display text-3xl">Creator</h1>
        <p className="text-[var(--text-2)] text-sm mt-1">
          Draft, score, schedule, and pitch — copy-content-first.
        </p>
      </header>

      <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kpi label="Drafts" value={drafts.length} href="/creator/calendar" />
        <Kpi label="Scheduled" value={scheduled.length} href="/creator/calendar" />
        <Kpi label="Posted" value={posted.length} href="/creator/analytics" />
        <Kpi label="Open collabs" value={openCollabs.length} href="/creator/collabs" />
      </section>

      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold">Recent drafts</h2>
          <Link href="/creator/composer" className="text-sm text-[var(--teal)] hover:underline">
            New post →
          </Link>
        </div>
        {drafts.length === 0 ? (
          <p className="text-sm text-[var(--text-3)]">
            No drafts yet.{" "}
            <Link href="/creator/composer" className="text-[var(--teal)] underline">
              Open the composer
            </Link>{" "}
            to start one.
          </p>
        ) : (
          <ul className="space-y-2">
            {drafts.slice(0, 6).map((p) => (
              <li
                key={p.id}
                className="rounded-md border border-white/10 bg-[var(--bg-2)] px-4 py-2 text-sm"
              >
                <span className="capitalize text-[var(--text-3)] mr-2">{p.platform}</span>
                <span className="text-[var(--text-1)]">
                  {p.body.slice(0, 120)}
                  {p.body.length > 120 ? "…" : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">Open collabs</h2>
        {openCollabs.length === 0 ? (
          <p className="text-sm text-[var(--text-3)]">
            No active brand collaborations.{" "}
            <Link href="/creator/collabs" className="text-[var(--teal)] underline">
              Track a new one
            </Link>
            .
          </p>
        ) : (
          <ul className="space-y-2">
            {openCollabs.slice(0, 5).map((c) => (
              <li
                key={c.id}
                className="rounded-md border border-white/10 bg-[var(--bg-2)] px-4 py-2 text-sm"
              >
                <strong className="text-[var(--text-0)]">{c.brand_name}</strong>
                <span className="ml-2 text-[var(--text-3)] capitalize">
                  {c.pitch_status.replace("_", " ")}
                </span>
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
