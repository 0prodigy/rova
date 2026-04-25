"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function SocialIntakePage() {
  const router = useRouter();
  const [goalPrompt, setGoalPrompt] = useState(
    "Grow my LinkedIn audience: weekly content plan + draft posts as copy-paste cards",
  );
  const [platform, setPlatform] = useState("linkedin");
  const [niche, setNiche] = useState("");
  const [weeklyCadence, setWeeklyCadence] = useState("4");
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
          goal_kind: "social",
          required_values: {
            platform,
            niche,
            weekly_cadence: weeklyCadence,
          },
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
      <h1 className="text-2xl font-semibold">Social-growth goal intake</h1>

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
        <span className="text-sm font-medium">Platform</span>
        <select
          className="mt-1 w-full border rounded p-2"
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
        >
          <option value="linkedin">LinkedIn</option>
          <option value="instagram">Instagram</option>
          <option value="twitter">X / Twitter</option>
        </select>
      </label>

      <label className="block">
        <span className="text-sm font-medium">Niche</span>
        <input
          className="mt-1 w-full border rounded p-2"
          required
          placeholder="AI agents, infra, product growth"
          value={niche}
          onChange={(e) => setNiche(e.target.value)}
        />
      </label>

      <label className="block">
        <span className="text-sm font-medium">Posts per week</span>
        <input
          type="number"
          min="1"
          max="14"
          className="mt-1 w-32 border rounded p-2"
          value={weeklyCadence}
          onChange={(e) => setWeeklyCadence(e.target.value)}
        />
      </label>

      <div className="border rounded p-3 bg-gray-50">
        <div className="text-sm font-medium">Optional</div>
        <button className="text-blue-600 text-sm mt-1" disabled>
          Connect {platform} (accelerator — dismissable)
        </button>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <button
        onClick={submit}
        disabled={submitting || !niche}
        className="bg-black text-white px-4 py-2 rounded disabled:opacity-50"
      >
        {submitting ? "Starting..." : "Start goal"}
      </button>
    </main>
  );
}
