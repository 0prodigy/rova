"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function PersonalIntakePage() {
  const router = useRouter();
  const [goalPrompt, setGoalPrompt] = useState(
    "Plan a 2-week trip to Tokyo under $3,000 with day-by-day itinerary",
  );
  const [budget, setBudget] = useState("3000");
  const [dates, setDates] = useState("");
  const [destination, setDestination] = useState("Tokyo");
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
          goal_kind: "personal",
          required_values: { budget, dates, destination },
        }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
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
      <h1 className="text-2xl font-semibold">Personal goal intake</h1>

      <label className="block">
        <span className="text-sm font-medium">Goal</span>
        <textarea className="mt-1 w-full border rounded p-2" rows={2}
          value={goalPrompt} onChange={(e) => setGoalPrompt(e.target.value)} />
      </label>
      <label className="block">
        <span className="text-sm font-medium">Destination</span>
        <input className="mt-1 w-full border rounded p-2" value={destination}
          onChange={(e) => setDestination(e.target.value)} />
      </label>
      <label className="block">
        <span className="text-sm font-medium">Dates (free text)</span>
        <input className="mt-1 w-full border rounded p-2" placeholder="2026-06-01 to 2026-06-14"
          value={dates} onChange={(e) => setDates(e.target.value)} />
      </label>
      <label className="block">
        <span className="text-sm font-medium">Budget (USD)</span>
        <input type="number" className="mt-1 w-40 border rounded p-2" value={budget}
          onChange={(e) => setBudget(e.target.value)} />
      </label>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <button onClick={submit} disabled={submitting || !destination || !dates}
        className="bg-black text-white px-4 py-2 rounded disabled:opacity-50">
        {submitting ? "Starting..." : "Start goal"}
      </button>
    </main>
  );
}
