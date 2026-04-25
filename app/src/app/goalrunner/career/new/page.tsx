"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function CareerIntakePage() {
  const router = useRouter();
  const [goalPrompt, setGoalPrompt] = useState(
    "Get me 10 qualified job leads + tailored cover letters as copy-paste cards",
  );
  const [resume, setResume] = useState("");
  const [targetRoles, setTargetRoles] = useState("");
  const [geography, setGeography] = useState("");
  const [weeklyBudget, setWeeklyBudget] = useState("10");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      const r = await fetch("/api/goals/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal_prompt: goalPrompt,
          goal_kind: "career",
          required_values: {
            resume,
            target_roles: targetRoles,
            geography,
            weekly_budget: weeklyBudget,
          },
        }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j?.error ?? `HTTP ${r.status}`);
      }
      const { run_id } = await r.json();
      router.push(`/goalrunner/goals/${run_id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="max-w-2xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Career goal intake</h1>
        <p className="text-sm text-gray-600 mt-1">
          Tell us about you. Rova will produce ready-to-paste application cards.
        </p>
      </div>

      <label className="block">
        <span className="text-sm font-medium">Goal</span>
        <textarea
          className="mt-1 w-full border rounded p-2"
          rows={2}
          value={goalPrompt}
          onChange={(e) => setGoalPrompt(e.target.value)}
        />
      </label>

      <label className="block">
        <span className="text-sm font-medium">Resume (paste)</span>
        <textarea
          className="mt-1 w-full border rounded p-2 font-mono text-xs"
          rows={8}
          required
          placeholder="Paste your resume text..."
          value={resume}
          onChange={(e) => setResume(e.target.value)}
        />
      </label>

      <label className="block">
        <span className="text-sm font-medium">Target roles</span>
        <input
          className="mt-1 w-full border rounded p-2"
          required
          placeholder="Senior SDE, ML Engineer, Backend"
          value={targetRoles}
          onChange={(e) => setTargetRoles(e.target.value)}
        />
      </label>

      <label className="block">
        <span className="text-sm font-medium">Geography</span>
        <input
          className="mt-1 w-full border rounded p-2"
          required
          placeholder="Bangalore, Remote-IN"
          value={geography}
          onChange={(e) => setGeography(e.target.value)}
        />
      </label>

      <label className="block">
        <span className="text-sm font-medium">Weekly application budget</span>
        <input
          type="number"
          min="1"
          max="50"
          className="mt-1 w-32 border rounded p-2"
          value={weeklyBudget}
          onChange={(e) => setWeeklyBudget(e.target.value)}
        />
      </label>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <button
        onClick={submit}
        disabled={submitting || !resume || !targetRoles || !geography}
        className="bg-black text-white px-4 py-2 rounded disabled:opacity-50"
      >
        {submitting ? "Starting..." : "Start goal"}
      </button>
    </main>
  );
}
