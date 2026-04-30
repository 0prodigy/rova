"use client";

/**
 * 4-step onboarding wizard:
 *   1) Upload resume
 *   2) Target roles + geography
 *   3) Work prefs (remote / visa / salary floor / work modes)
 *   4) Start matching → POST /api/goals/start (goal_kind=career).
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import ResumeUploader from "../_components/resume-uploader";

const WORK_MODES = ["remote", "hybrid", "onsite"] as const;

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [resumeUploaded, setResumeUploaded] = useState(false);
  const [targetRoles, setTargetRoles] = useState("");
  const [geography, setGeography] = useState("");
  const [salaryFloor, setSalaryFloor] = useState("180000");
  const [workAuth, setWorkAuth] = useState("US-citizen");
  const [modes, setModes] = useState<string[]>(["remote", "hybrid"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleMode(m: string) {
    setModes((s) => (s.includes(m) ? s.filter((x) => x !== m) : [...s, m]));
  }

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/goals/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal_kind: "career",
          goal_prompt:
            "Match me to relevant jobs and queue tailored cover letters as cards.",
          required_values: {
            target_roles: targetRoles,
            geography,
            salary_floor: Number(salaryFloor),
            work_auth: workAuth,
            work_modes: modes,
          },
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`);
      router.push("/jobright/matches");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl space-y-6" data-testid="jobright-onboarding">
      <header>
        <h1 className="font-display text-3xl">Get started</h1>
        <p className="text-sm text-[var(--text-2)] mt-1">
          Four quick steps and Rova starts matching.
        </p>
      </header>

      <ol className="flex gap-2 text-xs" aria-label="Onboarding progress">
        {[1, 2, 3, 4].map((n) => (
          <li
            key={n}
            aria-current={step === n ? "step" : undefined}
            className={`flex-1 rounded-md px-3 py-1 text-center ${
              step === n
                ? "bg-[var(--teal-glow)] text-[var(--teal)]"
                : step > n
                  ? "bg-[var(--bg-3)] text-[var(--text-2)]"
                  : "border border-white/10 text-[var(--text-3)]"
            }`}
          >
            Step {n}
          </li>
        ))}
      </ol>

      {step === 1 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">1. Upload your resume</h2>
          <ResumeUploader onUploaded={() => setResumeUploaded(true)} />
          <button
            disabled={!resumeUploaded}
            onClick={() => setStep(2)}
            className="rounded-md bg-[var(--teal)] px-4 py-2 text-sm font-medium text-black disabled:opacity-40"
          >
            Continue →
          </button>
        </section>
      )}

      {step === 2 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">2. Where + what</h2>
          <Field label="Target roles">
            <input
              className="input"
              value={targetRoles}
              onChange={(e) => setTargetRoles(e.target.value)}
              placeholder="Senior SDE, Staff ML Engineer"
              data-testid="target-roles"
            />
          </Field>
          <Field label="Geography">
            <input
              className="input"
              value={geography}
              onChange={(e) => setGeography(e.target.value)}
              placeholder="Remote-US, NYC, Bangalore"
              data-testid="geography"
            />
          </Field>
          <Nav onBack={() => setStep(1)} onNext={() => setStep(3)} canNext={!!targetRoles && !!geography} />
        </section>
      )}

      {step === 3 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">3. Work preferences</h2>
          <Field label="Salary floor (USD)">
            <input
              type="number"
              className="input w-40"
              value={salaryFloor}
              onChange={(e) => setSalaryFloor(e.target.value)}
            />
          </Field>
          <Field label="Work authorization">
            <select
              className="input"
              value={workAuth}
              onChange={(e) => setWorkAuth(e.target.value)}
            >
              <option value="US-citizen">US citizen / green card</option>
              <option value="needs-sponsorship">Needs visa sponsorship</option>
              <option value="EU-citizen">EU citizen</option>
              <option value="IN-citizen">India</option>
            </select>
          </Field>
          <Field label="Modes">
            <div className="flex gap-2">
              {WORK_MODES.map((m) => (
                <label
                  key={m}
                  className={`cursor-pointer rounded-md border px-3 py-1 text-sm capitalize ${
                    modes.includes(m)
                      ? "border-[var(--teal-dim)] bg-[var(--teal-glow)] text-[var(--teal)]"
                      : "border-white/10 text-[var(--text-2)]"
                  }`}
                >
                  <input
                    type="checkbox"
                    className="hidden"
                    checked={modes.includes(m)}
                    onChange={() => toggleMode(m)}
                  />
                  {m}
                </label>
              ))}
            </div>
          </Field>
          <Nav onBack={() => setStep(2)} onNext={() => setStep(4)} canNext={modes.length > 0} />
        </section>
      )}

      {step === 4 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">4. Ready to match</h2>
          <p className="text-sm text-[var(--text-2)]">
            We&apos;ll use your resume + prefs to surface jobs and draft tailored covers.
          </p>
          {error && <p className="text-sm text-[var(--red)]">{error}</p>}
          <button
            onClick={start}
            disabled={busy}
            data-testid="start-matching-btn"
            className="rounded-md bg-[var(--teal)] px-4 py-2 text-sm font-medium text-black disabled:opacity-40"
          >
            {busy ? "Starting…" : "Start matching"}
          </button>
        </section>
      )}

      <style>{`
        .input {
          background: var(--bg-3);
          border: 1px solid rgba(255,255,255,0.1);
          border-radius: 6px;
          padding: 0.5rem 0.75rem;
          font-size: 0.875rem;
          width: 100%;
        }
      `}</style>
    </main>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-sm font-medium text-[var(--text-1)] mb-1">{label}</span>
      {children}
    </label>
  );
}

function Nav({ onBack, onNext, canNext }: { onBack: () => void; onNext: () => void; canNext: boolean }) {
  return (
    <div className="flex gap-2">
      <button
        onClick={onBack}
        className="rounded-md border border-white/10 px-4 py-2 text-sm text-[var(--text-2)]"
      >
        ← Back
      </button>
      <button
        onClick={onNext}
        disabled={!canNext}
        className="rounded-md bg-[var(--teal)] px-4 py-2 text-sm font-medium text-black disabled:opacity-40"
      >
        Continue →
      </button>
    </div>
  );
}
