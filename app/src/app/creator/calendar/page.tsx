"use client";

import { useEffect, useState } from "react";
import { PLATFORM_CAPS } from "@/components/creator/platform-preview";

interface Post {
  id: string;
  platform: string;
  body: string;
  hashtags: string[];
  status: "draft" | "scheduled" | "posted" | "failed" | "archived";
  scheduled_for: string | null;
  posted_at: string | null;
  updated_at: string;
}

const COLUMNS: { key: Post["status"]; label: string }[] = [
  { key: "draft", label: "Draft" },
  { key: "scheduled", label: "Scheduled" },
  { key: "posted", label: "Posted" },
  { key: "archived", label: "Archived" },
];

export default function CreatorCalendarPage() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/creator/posts");
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`);
      setPosts((j.posts ?? []) as Post[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function move(id: string, status: Post["status"]) {
    try {
      const r = await fetch(`/api/creator/posts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j?.error ?? `HTTP ${r.status}`);
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <main className="space-y-6" data-testid="creator-calendar">
      <header>
        <h1 className="font-display text-3xl">Calendar</h1>
        <p className="text-sm text-[var(--text-2)] mt-1">
          Kanban view of your post pipeline. Move cards between columns to advance.
        </p>
      </header>

      {error && <p className="text-sm text-[var(--red,#ff5c5c)]">{error}</p>}

      <section className="grid gap-3 md:grid-cols-4">
        {COLUMNS.map((col) => {
          const inCol = posts.filter((p) => p.status === col.key);
          return (
            <div
              key={col.key}
              className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-3"
              data-testid={`calendar-col-${col.key}`}
            >
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-3)]">
                  {col.label}
                </h2>
                <span className="text-[10px] text-[var(--text-3)]">{inCol.length}</span>
              </div>
              {inCol.length === 0 ? (
                <p className="rounded border border-dashed border-white/10 p-3 text-xs text-[var(--text-3)]">
                  Empty.
                </p>
              ) : (
                <ul className="space-y-2">
                  {inCol.map((p) => {
                    const cap = PLATFORM_CAPS[p.platform];
                    return (
                      <li
                        key={p.id}
                        className="rounded-md border border-white/10 bg-[var(--bg-3)] p-3 text-xs"
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span
                            className="inline-block h-1.5 w-1.5 rounded-full"
                            style={{ background: cap?.accent ?? "#888" }}
                            aria-hidden
                          />
                          <span className="font-semibold text-[var(--text-1)]">
                            {cap?.label ?? p.platform}
                          </span>
                          {p.scheduled_for && (
                            <span className="ml-auto text-[var(--text-3)]">
                              {new Date(p.scheduled_for).toLocaleString()}
                            </span>
                          )}
                        </div>
                        <p className="line-clamp-3 text-[var(--text-2)] whitespace-pre-wrap">
                          {p.body}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {COLUMNS.filter((c) => c.key !== p.status).map((c) => (
                            <button
                              type="button"
                              key={c.key}
                              onClick={() => move(p.id, c.key)}
                              className="rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-[var(--text-3)] hover:text-[var(--text-1)] hover:border-white/20"
                            >
                              → {c.label}
                            </button>
                          ))}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </section>

      {busy && <p className="text-xs text-[var(--text-3)]">Loading…</p>}
    </main>
  );
}
