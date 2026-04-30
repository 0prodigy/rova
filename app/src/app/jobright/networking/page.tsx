"use client";

import { useEffect, useState } from "react";
import type { Contact } from "@/lib/jobright-mock";

export default function NetworkingPage() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [drafted, setDrafted] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const r = await fetch("/api/jobright/contacts");
        if (!r.ok) {
          throw new Error(`Contacts unavailable (HTTP ${r.status}).`);
        }
        const j = await r.json();
        if (!cancelled) setContacts(j.contacts ?? []);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load contacts.");
          setContacts([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function draftOutreach(c: Contact) {
    setBusyId(c.id);
    try {
      await fetch("/api/goals/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal_kind: "career",
          goal_prompt:
            `Draft a LinkedIn outreach message to ${c.name}, ${c.title} at ${c.company}.`,
          required_values: {
            action: "draft_outreach",
            contact_name: c.name,
            contact_title: c.title,
            contact_company: c.company,
            contact_url: c.profile_url,
          },
        }),
      });
      // local fallback draft so the UI shows something even when backend is offline
      setDrafted((prev) => ({
        ...prev,
        [c.id]:
          `Hi ${c.name.split(" ")[0]} — I noticed your work at ${c.company} on ${c.title.toLowerCase()} topics. ` +
          `I'm exploring senior roles there and would love your read on the team. Open to a 15-min chat?`,
      }));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="space-y-6" data-testid="networking-page">
      <header>
        <h1 className="font-display text-3xl">Networking</h1>
        <p className="text-sm text-[var(--text-2)]">
          People at your target companies — alumni and 2nd-degree connections.
        </p>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--red)]/40 bg-[var(--red)]/10 p-3 text-sm text-[var(--red)]"
        >
          {error}
        </div>
      )}

      {loading ? (
        <ul className="grid gap-3 md:grid-cols-2" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => (
            <li
              key={i}
              className="h-32 rounded-xl border border-white/10 bg-[var(--bg-2)] animate-pulse"
            />
          ))}
        </ul>
      ) : contacts.length === 0 && !error ? (
        <div
          data-testid="networking-empty-state"
          className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-8 text-center text-sm text-[var(--text-2)]"
        >
          No contacts yet. Add one manually below or wait for the alumni-search
          agent to populate this list.
        </div>
      ) : null}

      <ul className="grid gap-3 md:grid-cols-2">
        {contacts.map((c) => (
          <li
            key={c.id}
            className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-medium text-[var(--text-0)]">{c.name}</h3>
                <p className="text-sm text-[var(--text-2)]">
                  {c.title} · {c.company}
                </p>
                <p className="text-xs text-[var(--text-3)] mt-1">
                  source: {c.source} ·
                  {" "}relevance: {(c.relevance_score * 100).toFixed(0)}
                </p>
              </div>
              <a
                href={c.profile_url}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-[var(--teal)] hover:underline"
              >
                view ↗
              </a>
            </div>
            <button
              onClick={() => draftOutreach(c)}
              disabled={busyId === c.id}
              className="mt-3 rounded-md bg-[var(--teal)] px-3 py-1.5 text-xs font-medium text-black disabled:opacity-50"
            >
              {busyId === c.id ? "Drafting…" : "Draft outreach message"}
            </button>
            {drafted[c.id] && (
              <pre className="mt-3 whitespace-pre-wrap rounded-md bg-[var(--bg-3)] p-3 text-xs text-[var(--text-1)]">
                {drafted[c.id]}
              </pre>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
