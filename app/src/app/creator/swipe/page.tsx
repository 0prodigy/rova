"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import SwipeCard from "@/components/creator/swipe-card";

interface SwipeRow {
  id: string;
  title: string;
  body: Record<string, unknown> | string;
  tags?: string[];
  use_count?: number;
  similarity?: number;
  source_url?: string | null;
}

export default function SwipeFilePage() {
  const router = useRouter();
  const [items, setItems] = useState<SwipeRow[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newUrl, setNewUrl] = useState("");

  async function load(query?: string) {
    setBusy(true);
    setError(null);
    try {
      const url = query ? `/api/creator/swipe?q=${encodeURIComponent(query)}` : "/api/creator/swipe";
      const r = await fetch(url);
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`);
      setItems((j.matches ?? []) as SwipeRow[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function adaptToVoice(patternId: string) {
    setBusy(true);
    setError(null);
    try {
      // Fire the swipe_match + brand_voice_match chain via the agent. The
      // composer is where the user lands; the agent will fill the active
      // draft body once the goal completes.
      await fetch("/api/goals/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal_kind: "creator_adapt_post",
          goal_prompt:
            "Adapt the chosen swipe-file pattern into a post in the user's voice.",
          required_values: { swipe_pattern_id: patternId },
        }),
      });
      router.push("/creator/composer");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function ingest() {
    if (!newTitle || !newBody) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/creator/swipe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle,
          body: newBody,
          source_url: newUrl || null,
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`);
      setNewTitle("");
      setNewBody("");
      setNewUrl("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="space-y-6" data-testid="creator-swipe">
      <header>
        <h1 className="font-display text-3xl">Swipe file</h1>
        <p className="text-sm text-[var(--text-2)] mt-1">
          Save high-performing posts you want to pattern-match against. Search is
          semantic — paste a topic, get the most similar saved patterns back.
        </p>
      </header>

      <section className="grid gap-3 md:grid-cols-[1fr_auto]">
        <input
          className="cinput"
          placeholder="Search swipe-file (semantic) — e.g. 'opener that earns the click'"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") load(q);
          }}
        />
        <button
          type="button"
          onClick={() => load(q)}
          disabled={busy}
          className="rounded-md bg-[var(--teal)] px-3 py-2 text-sm font-medium text-black disabled:opacity-40"
        >
          {busy ? "Searching…" : "Search"}
        </button>
      </section>

      <section className="space-y-2 rounded-xl border border-white/10 bg-[var(--bg-2)] p-4">
        <h2 className="text-sm font-semibold">Add to swipe file</h2>
        <input
          className="cinput"
          placeholder="Title (e.g. 'Hook: counter-intuitive claim')"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
        />
        <textarea
          className="cinput min-h-[100px] font-mono text-xs"
          placeholder="Paste the post body…"
          value={newBody}
          onChange={(e) => setNewBody(e.target.value)}
        />
        <input
          className="cinput"
          placeholder="Source URL (optional)"
          value={newUrl}
          onChange={(e) => setNewUrl(e.target.value)}
        />
        <button
          type="button"
          onClick={ingest}
          disabled={busy || !newTitle || !newBody}
          className="rounded-md border border-[var(--teal-dim)] bg-[var(--teal-glow)] px-3 py-1.5 text-sm text-[var(--teal)] disabled:opacity-40"
        >
          Save pattern
        </button>
      </section>

      {error && <p className="text-sm text-[var(--red,#ff5c5c)]">{error}</p>}

      {items.length === 0 ? (
        <p className="text-sm text-[var(--text-3)]">
          No swipe-file entries yet. Save 3–5 posts you wish you&apos;d written —
          their patterns become recall fuel for future drafts.
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {items.map((p) => (
            <SwipeCard key={p.id} pattern={p} onAdapt={adaptToVoice} />
          ))}
        </div>
      )}

      <style>{`
        .cinput {
          background: var(--bg-3);
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 6px;
          padding: 0.5rem 0.75rem;
          font-size: 0.875rem;
          width: 100%;
          color: var(--text-0);
        }
      `}</style>
    </main>
  );
}
