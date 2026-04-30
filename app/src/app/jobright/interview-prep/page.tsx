"use client";

import { useEffect, useState } from "react";

type Story = {
  id: string;
  title: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  reflection: string;
  tags: string[];
  source_run_id: string | null;
  created_at: string;
};

const EMPTY_FORM: Omit<Story, "id" | "source_run_id" | "created_at"> = {
  title: "",
  situation: "",
  task: "",
  action: "",
  result: "",
  reflection: "",
  tags: [],
};

export default function InterviewPrepPage() {
  const [jobTitle, setJobTitle] = useState("Senior Backend Engineer");
  const [company, setCompany] = useState("Stripe");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runId, setRunId] = useState<string | null>(null);

  const [stories, setStories] = useState<Story[]>([]);
  const [storiesReady, setStoriesReady] = useState(true);
  const [storiesLoading, setStoriesLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [tagsInput, setTagsInput] = useState("");
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  async function loadStories() {
    setStoriesLoading(true);
    try {
      const r = await fetch("/api/jobright/stories");
      if (!r.ok) {
        setStoriesReady(false);
        setStories([]);
        return;
      }
      const j = await r.json();
      setStoriesReady(j.pattern_bank_ready !== false);
      setStories(j.stories ?? []);
    } catch {
      setStoriesReady(false);
      setStories([]);
    } finally {
      setStoriesLoading(false);
    }
  }

  useEffect(() => {
    loadStories();
  }, []);

  async function run() {
    setBusy(true);
    setError(null);
    setRunId(null);
    try {
      const r = await fetch("/api/goals/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal_kind: "career",
          goal_prompt: `Run a mock interview for a ${jobTitle} role at ${company}. Generate questions, draft answers using my resume, and rewrite each answer in STAR format. When the answer is high-quality, persist it via the star_story tool.`,
          required_values: {
            action: "mock_interview",
            job_title: jobTitle,
            company,
          },
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (j?.run_id) {
        setRunId(j.run_id);
      } else {
        setError("Backend offline — try again once it's reachable.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function submitStory(e: React.FormEvent) {
    e.preventDefault();
    setSubmitBusy(true);
    setSubmitError(null);
    try {
      const tags = tagsInput
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const r = await fetch("/api/jobright/stories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, tags }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setSubmitError(j.error ?? `Failed to save story (HTTP ${r.status}).`);
        return;
      }
      setForm(EMPTY_FORM);
      setTagsInput("");
      await loadStories();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setSubmitBusy(false);
    }
  }

  return (
    <main className="space-y-8" data-testid="interview-prep-page">
      <header>
        <h1 className="font-display text-3xl">Interview prep</h1>
        <p className="text-sm text-[var(--text-2)]">
          STAR story bank + mock interview tailored to a role and your resume.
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

      {error && <p className="text-xs text-[var(--amber)]" role="alert">{error}</p>}
      {runId && (
        <p className="text-xs text-[var(--text-3)]">
          Started — run {runId.slice(0, 8)}… STAR rewrites will land in your story bank below.
        </p>
      )}

      <section data-testid="story-bank">
        <h2 className="text-lg font-semibold mb-3">Your stories</h2>

        {!storiesReady && (
          <div className="rounded-xl border border-[var(--amber)]/40 bg-[var(--amber)]/5 p-4 text-sm text-[var(--amber)]">
            Story bank is offline — Fleet CORE migration 035 (pattern_bank) is
            still pending. Once it lands, stories saved here and emitted by
            mock-interview runs will appear automatically.
          </div>
        )}

        {storiesLoading ? (
          <ul className="space-y-2" aria-busy="true">
            {Array.from({ length: 3 }).map((_, i) => (
              <li
                key={i}
                className="h-14 rounded-lg border border-white/8 bg-[var(--bg-2)] animate-pulse"
              />
            ))}
          </ul>
        ) : stories.length === 0 && storiesReady ? (
          <p className="text-sm text-[var(--text-3)]">
            No stories yet. Add one below or run a mock interview to seed them.
          </p>
        ) : (
          <ul className="space-y-2">
            {stories.map((s) => {
              const open = expanded === s.id;
              return (
                <li
                  key={s.id}
                  className="rounded-lg border border-white/10 bg-[var(--bg-2)]"
                >
                  <button
                    type="button"
                    onClick={() => setExpanded(open ? null : s.id)}
                    aria-expanded={open}
                    className="flex w-full items-center justify-between p-3 text-left text-sm"
                  >
                    <span className="font-medium text-[var(--text-0)]">{s.title || "(untitled)"}</span>
                    <span className="flex items-center gap-2">
                      {s.tags?.map((t) => (
                        <span
                          key={t}
                          className="rounded-md bg-white/8 px-1.5 py-0.5 text-[10px] text-[var(--text-2)]"
                        >
                          {t}
                        </span>
                      ))}
                      <span className="text-xs text-[var(--text-3)]">{open ? "▾" : "▸"}</span>
                    </span>
                  </button>
                  {open && (
                    <dl className="space-y-2 border-t border-white/8 px-3 py-3 text-xs text-[var(--text-1)]">
                      <Field label="Situation" value={s.situation} />
                      <Field label="Task" value={s.task} />
                      <Field label="Action" value={s.action} />
                      <Field label="Result" value={s.result} />
                      {s.reflection && <Field label="Reflection" value={s.reflection} />}
                    </dl>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">Add story</h2>
        <form
          onSubmit={submitStory}
          className="space-y-3 rounded-xl border border-white/10 bg-[var(--bg-2)] p-4"
        >
          <FormRow label="Title">
            <input
              required
              className="input"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Migrated checkout to Stripe in 5 days"
            />
          </FormRow>
          <FormRow label="Situation">
            <textarea
              required
              rows={2}
              className="input"
              value={form.situation}
              onChange={(e) => setForm({ ...form, situation: e.target.value })}
            />
          </FormRow>
          <FormRow label="Task">
            <textarea
              rows={2}
              className="input"
              value={form.task}
              onChange={(e) => setForm({ ...form, task: e.target.value })}
            />
          </FormRow>
          <FormRow label="Action">
            <textarea
              required
              rows={3}
              className="input"
              value={form.action}
              onChange={(e) => setForm({ ...form, action: e.target.value })}
            />
          </FormRow>
          <FormRow label="Result">
            <textarea
              required
              rows={2}
              className="input"
              value={form.result}
              onChange={(e) => setForm({ ...form, result: e.target.value })}
            />
          </FormRow>
          <FormRow label="Reflection">
            <textarea
              rows={2}
              className="input"
              value={form.reflection}
              onChange={(e) => setForm({ ...form, reflection: e.target.value })}
            />
          </FormRow>
          <FormRow label="Tags (comma separated)">
            <input
              className="input"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="leadership, infra, payments"
            />
          </FormRow>
          {submitError && (
            <p role="alert" className="text-sm text-[var(--red)]">{submitError}</p>
          )}
          <button
            type="submit"
            disabled={submitBusy}
            className="rounded-md bg-[var(--teal)] px-4 py-2 text-sm font-medium text-black disabled:opacity-50"
          >
            {submitBusy ? "Saving…" : "Save story"}
          </button>
        </form>
      </section>

      <style>{`
        .input {
          width: 100%;
          background: var(--bg-3);
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 6px;
          padding: 0.5rem 0.75rem;
          font-size: 0.875rem;
          color: var(--text-0);
        }
      `}</style>
    </main>
  );
}

function FormRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs uppercase tracking-wider text-[var(--text-3)] mb-1">
        {label}
      </span>
      {children}
    </label>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-wider text-[var(--text-3)]">{label}</dt>
      <dd className="whitespace-pre-wrap text-[var(--text-1)]">{value || "—"}</dd>
    </div>
  );
}
