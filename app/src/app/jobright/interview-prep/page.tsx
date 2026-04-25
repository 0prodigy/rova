"use client";

import { useState } from "react";

type Card = { id: string; type: "question" | "answer" | "star"; text: string };

const SEED: Card[] = [
  { id: "q1", type: "question", text: "Tell me about a time you led a project under ambiguity." },
  { id: "q2", type: "question", text: "Walk through your most technically complex shipped system." },
  { id: "q3", type: "question", text: "How do you make tradeoffs between latency and consistency?" },
  { id: "q4", type: "question", text: "Describe a conflict with a peer and how you resolved it." },
];

export default function InterviewPrepPage() {
  const [jobTitle, setJobTitle] = useState("Senior Backend Engineer");
  const [company, setCompany] = useState("Stripe");
  const [busy, setBusy] = useState(false);
  const [cards, setCards] = useState<Card[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/goals/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal_kind: "career",
          goal_prompt: `Run a mock interview for a ${jobTitle} role at ${company}. Generate questions, draft answers using my resume, and rewrite each answer in STAR format.`,
          required_values: {
            action: "mock_interview",
            job_title: jobTitle,
            company,
          },
        }),
      });
      const j = await r.json().catch(() => ({}));
      // optimistic local cards so the UI is exercised even without backend
      const local: Card[] = [
        ...SEED,
        ...SEED.map((s) => ({
          id: `a_${s.id}`,
          type: "answer" as const,
          text: `Answer (resume-tailored, draft): I would draw on my work shipping production systems at scale, e.g. owning the [system] migration, and frame it around the role's emphasis on ${jobTitle} concerns at ${company}.`,
        })),
        ...SEED.map((s) => ({
          id: `s_${s.id}`,
          type: "star" as const,
          text: `STAR · Situation: …\nTask: …\nAction: …\nResult: …`,
        })),
      ];
      setCards(local);
      if (!j?.run_id) {
        setError("Backend offline — local mock cards rendered.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const grouped: Record<Card["type"], Card[]> = {
    question: cards.filter((c) => c.type === "question"),
    answer: cards.filter((c) => c.type === "answer"),
    star: cards.filter((c) => c.type === "star"),
  };

  return (
    <main className="space-y-6" data-testid="interview-prep-page">
      <header>
        <h1 className="font-display text-3xl">Interview prep</h1>
        <p className="text-sm text-[var(--text-2)]">
          Mock interview tailored to a role + your resume.
        </p>
      </header>

      <section className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-4 flex flex-wrap gap-3 items-end">
        <label className="flex flex-col text-xs text-[var(--text-2)]">
          Job title
          <input
            className="mt-1 rounded-md border border-white/10 bg-[var(--bg-3)] px-3 py-2 text-sm"
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
          />
        </label>
        <label className="flex flex-col text-xs text-[var(--text-2)]">
          Company
          <input
            className="mt-1 rounded-md border border-white/10 bg-[var(--bg-3)] px-3 py-2 text-sm"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
          />
        </label>
        <button
          onClick={run}
          disabled={busy}
          className="rounded-md bg-[var(--teal)] px-4 py-2 text-sm font-medium text-black disabled:opacity-50"
        >
          {busy ? "Running…" : "Run mock interview"}
        </button>
      </section>

      {error && <p className="text-xs text-[var(--amber)]">{error}</p>}

      <section className="grid gap-4 md:grid-cols-3">
        {(["question", "answer", "star"] as const).map((bucket) => (
          <div key={bucket}>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-2)] mb-2">
              {bucket === "star" ? "STAR rewrites" : `${bucket}s`}
            </h2>
            <ul className="space-y-2">
              {grouped[bucket].map((c) => (
                <li
                  key={c.id}
                  className="rounded-lg border border-white/10 bg-[var(--bg-2)] p-3 text-xs text-[var(--text-1)] whitespace-pre-wrap"
                >
                  {c.text}
                </li>
              ))}
              {grouped[bucket].length === 0 && (
                <li className="text-xs text-[var(--text-3)]">— run a session to populate —</li>
              )}
            </ul>
          </div>
        ))}
      </section>
    </main>
  );
}
