"use client";

/**
 * 4-step brand-voice onboarding form. Sibling to the Jobright onboarding.
 * On submit, POST /api/creator/voice → POST /api/goals/start (goal_kind=
 * 'creator_setup') → redirect supplied via `onComplete`.
 */
import { useState } from "react";

const ARCHETYPES = [
  { key: "thought-leader", label: "Thought leader" },
  { key: "build-in-public", label: "Build in public" },
  { key: "lifestyle", label: "Lifestyle" },
  { key: "edutainment", label: "Edutainment" },
  { key: "custom", label: "Custom" },
] as const;

const AUDIENCE = [
  { key: "ic-engineer", label: "IC engineer" },
  { key: "founder", label: "Founder" },
  { key: "ops-lead", label: "Ops lead" },
  { key: "designer", label: "Designer" },
  { key: "creator", label: "Other creator" },
] as const;

const PLATFORMS = ["linkedin", "x", "instagram", "tiktok", "threads", "youtube", "bluesky"] as const;

interface Props {
  onComplete: (profileId: string) => void;
}

export default function BrandVoiceForm({ onComplete }: Props) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [archetype, setArchetype] = useState<string>("");
  const [niches, setNiches] = useState("");
  const [audience, setAudience] = useState<string>("");
  const [samples, setSamples] = useState("");
  const [cadence, setCadence] = useState<Record<string, string>>({});
  const [followersGoal, setFollowersGoal] = useState("200");
  const [collabsGoal, setCollabsGoal] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function setCadenceFor(p: string, v: string) {
    setCadence((s) => ({ ...s, [p]: v }));
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const sampleArr = samples
        .split(/\n{2,}|\n---\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const r = await fetch("/api/creator/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name || "My brand voice",
          archetype: archetype || null,
          niches: niches.split(",").map((s) => s.trim()).filter(Boolean),
          audience_archetype: audience || null,
          voice_attributes: {
            persona_examples: sampleArr,
            // Tone/register/banned/signature inferred later by post_compose chain.
            tone: null,
            register: null,
            banned_phrases: [],
            signature_phrases: [],
          },
          posting_cadence: cadence,
          goals: {
            weekly_followers: Number(followersGoal),
            monthly_collabs: Number(collabsGoal),
          },
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`);

      // Kick off the agent's setup goal so voice_attributes get LLM-filled.
      await fetch("/api/goals/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal_kind: "creator_setup",
          goal_prompt:
            "Analyse the user's voice samples and fill out tone/register/signature/banned phrases.",
          required_values: {
            voice_profile_id: j?.profile?.id,
            samples: sampleArr,
          },
        }),
      }).catch(() => null);

      onComplete(j?.profile?.id ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-5" data-testid="creator-voice-form">
      <ol className="flex gap-2 text-xs">
        {[1, 2, 3, 4].map((n) => (
          <li
            key={n}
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
        <div className="space-y-3">
          <h2 className="text-lg font-semibold">1. Pick an archetype</h2>
          <Field label="Profile name">
            <input
              className="cinput"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Akash personal brand"
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            {ARCHETYPES.map((a) => (
              <button
                key={a.key}
                type="button"
                onClick={() => setArchetype(a.key)}
                className={`rounded-md border px-3 py-1.5 text-sm ${
                  archetype === a.key
                    ? "border-[var(--teal-dim)] bg-[var(--teal-glow)] text-[var(--teal)]"
                    : "border-white/10 text-[var(--text-2)] hover:border-white/20"
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>
          <Nav onBack={null} onNext={() => setStep(2)} canNext={!!archetype} />
        </div>
      )}

      {step === 2 && (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold">2. Niches & audience</h2>
          <Field label="Niches (comma-separated)">
            <input
              className="cinput"
              value={niches}
              onChange={(e) => setNiches(e.target.value)}
              placeholder="ai-agents, solopreneur, devtools"
            />
          </Field>
          <Field label="Audience archetype">
            <select className="cinput" value={audience} onChange={(e) => setAudience(e.target.value)}>
              <option value="">Pick one…</option>
              {AUDIENCE.map((a) => (
                <option key={a.key} value={a.key}>
                  {a.label}
                </option>
              ))}
            </select>
          </Field>
          <Nav onBack={() => setStep(1)} onNext={() => setStep(3)} canNext={!!niches && !!audience} />
        </div>
      )}

      {step === 3 && (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold">3. Voice samples</h2>
          <p className="text-xs text-[var(--text-3)]">
            Paste 3–5 representative posts you&apos;ve written. Separate with a blank line.
            We&apos;ll extract tone, register, and signature phrases.
          </p>
          <textarea
            className="cinput min-h-[180px] font-mono text-xs"
            value={samples}
            onChange={(e) => setSamples(e.target.value)}
            placeholder={"Sample 1...\n\nSample 2...\n\nSample 3..."}
          />
          <Nav
            onBack={() => setStep(2)}
            onNext={() => setStep(4)}
            canNext={samples.split(/\n{2,}/).filter((s) => s.trim()).length >= 1}
          />
        </div>
      )}

      {step === 4 && (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold">4. Cadence & goals</h2>
          <Field label="Posting cadence per platform">
            <div className="grid grid-cols-2 gap-2">
              {PLATFORMS.map((p) => (
                <label key={p} className="flex items-center gap-2 text-sm capitalize">
                  <span className="w-20 text-[var(--text-2)]">{p}</span>
                  <input
                    className="cinput"
                    placeholder="e.g. 3/week"
                    value={cadence[p] ?? ""}
                    onChange={(e) => setCadenceFor(p, e.target.value)}
                  />
                </label>
              ))}
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Weekly followers goal">
              <input
                type="number"
                className="cinput"
                value={followersGoal}
                onChange={(e) => setFollowersGoal(e.target.value)}
              />
            </Field>
            <Field label="Monthly collabs goal">
              <input
                type="number"
                className="cinput"
                value={collabsGoal}
                onChange={(e) => setCollabsGoal(e.target.value)}
              />
            </Field>
          </div>
          {error && <p className="text-sm text-[var(--red,#ff5c5c)]">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="rounded-md border border-white/10 px-4 py-2 text-sm text-[var(--text-2)]"
            >
              ← Back
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={busy}
              data-testid="creator-voice-submit"
              className="rounded-md bg-[var(--teal)] px-4 py-2 text-sm font-medium text-black disabled:opacity-40"
            >
              {busy ? "Saving…" : "Save & start composing"}
            </button>
          </div>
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
    </section>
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

function Nav({
  onBack,
  onNext,
  canNext,
}: {
  onBack: (() => void) | null;
  onNext: () => void;
  canNext: boolean;
}) {
  return (
    <div className="flex gap-2">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="rounded-md border border-white/10 px-4 py-2 text-sm text-[var(--text-2)]"
        >
          ← Back
        </button>
      )}
      <button
        type="button"
        onClick={onNext}
        disabled={!canNext}
        className="rounded-md bg-[var(--teal)] px-4 py-2 text-sm font-medium text-black disabled:opacity-40"
      >
        Continue →
      </button>
    </div>
  );
}
