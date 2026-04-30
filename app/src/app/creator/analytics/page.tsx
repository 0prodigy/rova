"use client";

import { useEffect, useMemo, useState } from "react";
import { PLATFORM_CAPS } from "@/components/creator/platform-preview";

interface Post {
  id: string;
  platform: string;
  body: string;
  status: string;
  posted_at: string | null;
  metrics: { likes?: number; comments?: number; shares?: number; reach?: number } | null;
}

export default function CreatorAnalyticsPage() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/creator/posts?status=posted")
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!ok) {
          setError(j?.error ?? "load failed");
          return;
        }
        setPosts((j.posts ?? []) as Post[]);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const byPlatform = useMemo(() => {
    const m = new Map<string, Post[]>();
    for (const p of posts) {
      const arr = m.get(p.platform) ?? [];
      arr.push(p);
      m.set(p.platform, arr);
    }
    return m;
  }, [posts]);

  return (
    <main className="space-y-6" data-testid="creator-analytics">
      <header>
        <h1 className="font-display text-3xl">Analytics</h1>
        <p className="text-sm text-[var(--text-2)] mt-1">
          Posted-post performance + scoring history. Connect a platform later
          to backfill real engagement metrics.
        </p>
      </header>

      {error && <p className="text-sm text-[var(--red,#ff5c5c)]">{error}</p>}

      {posts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/15 bg-[var(--bg-2)] p-6 text-sm text-[var(--text-3)]">
          <p className="mb-2 font-medium text-[var(--text-1)]">No posted posts yet.</p>
          <p>
            Once you mark drafts as posted (calendar → posted), they show up here.
            Connect a platform to auto-pull likes/comments/shares.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {Array.from(byPlatform.entries()).map(([platform, list]) => {
            const cap = PLATFORM_CAPS[platform];
            return (
              <section key={platform} className="space-y-2">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ background: cap?.accent ?? "#888" }}
                    aria-hidden
                  />
                  {cap?.label ?? platform}{" "}
                  <span className="text-[var(--text-3)] text-xs">({list.length})</span>
                </h2>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[var(--text-3)]">
                      <th className="py-1 pr-2">Posted</th>
                      <th className="py-1 pr-2">Body</th>
                      <th className="py-1 pr-2 text-right">Likes</th>
                      <th className="py-1 pr-2 text-right">Comments</th>
                      <th className="py-1 pr-2 text-right">Shares</th>
                      <th className="py-1 text-right">Reach</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((p) => (
                      <tr key={p.id} className="border-t border-white/5 align-top">
                        <td className="py-1 pr-2 text-[var(--text-3)] whitespace-nowrap">
                          {p.posted_at ? new Date(p.posted_at).toLocaleDateString() : "—"}
                        </td>
                        <td className="py-1 pr-2 text-[var(--text-1)]">
                          <span className="line-clamp-2">{p.body}</span>
                        </td>
                        <td className="py-1 pr-2 text-right tabular-nums">
                          {p.metrics?.likes ?? "—"}
                        </td>
                        <td className="py-1 pr-2 text-right tabular-nums">
                          {p.metrics?.comments ?? "—"}
                        </td>
                        <td className="py-1 pr-2 text-right tabular-nums">
                          {p.metrics?.shares ?? "—"}
                        </td>
                        <td className="py-1 text-right tabular-nums">
                          {p.metrics?.reach ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}
