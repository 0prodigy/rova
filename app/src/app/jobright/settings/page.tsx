"use client";

import { useCallback, useEffect, useState } from "react";
import ResumeUploader from "../_components/resume-uploader";
import ByokSection from "../_components/byok-section";

type Resume = {
  id: string;
  name: string;
  source: string;
  ats_score: number | null;
  is_primary: boolean;
  created_at: string;
};

export default function SettingsPage() {
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [prefs, setPrefs] = useState({
    target_roles: "Senior SDE",
    geography: "Remote-US",
    salary_floor: "200000",
    work_auth: "US-citizen",
    work_modes: "remote, hybrid",
  });
  const [notifs, setNotifs] = useState({
    email_daily_digest: true,
    push_new_match: false,
    sms_interview: false,
  });
  const [savedToast, setSavedToast] = useState(false);

  // Stable handler for child callbacks (uploader, primary toggle, delete).
  const load = useCallback(async () => {
    const r = await fetch("/api/jobright/resumes");
    const j = await r.json();
    setResumes(j.resumes ?? []);
  }, []);

  // Load-once on mount, with cancellation guard so an unmount mid-fetch
  // doesn't setState on a torn-down component (satisfies
  // react-hooks/set-state-in-effect — setState is gated on `cancelled`).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await fetch("/api/jobright/resumes");
      const j = await r.json();
      if (cancelled) return;
      setResumes(j.resumes ?? []);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function setPrimary(id: string) {
    await fetch(`/api/jobright/resumes/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_primary: true }),
    });
    load();
  }

  async function del(id: string) {
    await fetch(`/api/jobright/resumes/${id}`, { method: "DELETE" });
    load();
  }

  function savePrefs() {
    // Prefs persistence to a user_preferences table is a P5 ticket. For now
    // they live in localStorage so the UI is fully exercisable.
    localStorage.setItem("jobright_prefs", JSON.stringify(prefs));
    localStorage.setItem("jobright_notifs", JSON.stringify(notifs));
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2000);
  }

  return (
    <main className="space-y-8 max-w-3xl" data-testid="settings-page">
      <header>
        <h1 className="font-display text-3xl">Settings</h1>
        <p className="text-sm text-[var(--text-2)]">
          Resumes, preferences, notifications.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Resumes</h2>
        <ResumeUploader onUploaded={load} />
        <ul className="space-y-2">
          {resumes.map((r) => (
            <li
              key={r.id}
              className="flex items-center justify-between rounded-lg border border-white/10 bg-[var(--bg-2)] px-4 py-3"
            >
              <div>
                <div className="font-medium">{r.name}</div>
                <div className="text-xs text-[var(--text-3)]">
                  {r.source} · ATS {r.ats_score ?? "—"}
                  {r.is_primary && (
                    <span className="ml-2 rounded-md bg-[var(--teal-glow)] px-1.5 py-0.5 text-[var(--teal)]">
                      primary
                    </span>
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                {!r.is_primary && (
                  <button
                    onClick={() => setPrimary(r.id)}
                    className="text-xs rounded-md border border-white/10 px-2 py-1 hover:bg-white/5"
                  >
                    Set primary
                  </button>
                )}
                <button
                  onClick={() => del(r.id)}
                  className="text-xs rounded-md border border-[var(--red)] px-2 py-1 text-[var(--red)] hover:bg-[var(--red)]/10"
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
          {resumes.length === 0 && (
            <li className="text-xs text-[var(--text-3)]">No resumes yet.</li>
          )}
        </ul>
      </section>

      <ByokSection />

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Preferences</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {([
            ["target_roles", "Target roles"],
            ["geography", "Geography"],
            ["salary_floor", "Salary floor (USD)"],
            ["work_auth", "Work authorization"],
            ["work_modes", "Work modes"],
          ] as [keyof typeof prefs, string][]).map(([k, label]) => (
            <label key={k} className="flex flex-col text-xs text-[var(--text-2)]">
              {label}
              <input
                className="mt-1 rounded-md border border-white/10 bg-[var(--bg-3)] px-3 py-2 text-sm"
                value={prefs[k]}
                onChange={(e) => setPrefs({ ...prefs, [k]: e.target.value })}
              />
            </label>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Notifications</h2>
        {([
          ["email_daily_digest", "Email me the daily digest"],
          ["push_new_match", "Browser push on a new top-tier match"],
          ["sms_interview", "SMS for interview reminders"],
        ] as [keyof typeof notifs, string][]).map(([k, label]) => (
          <label key={k} className="flex items-center justify-between rounded-lg border border-white/10 bg-[var(--bg-2)] px-4 py-3 text-sm">
            <span>{label}</span>
            <input
              type="checkbox"
              checked={notifs[k]}
              onChange={(e) => setNotifs({ ...notifs, [k]: e.target.checked })}
            />
          </label>
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Account</h2>
        <p className="text-sm text-[var(--text-2)]">
          You&apos;re signed in as the dev user (local).
        </p>
        <a
          href="/api/auth/signout"
          className="inline-block rounded-md border border-[var(--red)] px-3 py-1.5 text-xs text-[var(--red)] hover:bg-[var(--red)]/10"
        >
          Sign out
        </a>
      </section>

      <div className="sticky bottom-4 flex justify-end">
        <button
          onClick={savePrefs}
          className="rounded-md bg-[var(--teal)] px-4 py-2 text-sm font-medium text-black"
        >
          {savedToast ? "Saved!" : "Save settings"}
        </button>
      </div>
    </main>
  );
}
