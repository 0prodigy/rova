"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

type GoalSummary = {
  run_id: string;
  goal: string;
  goal_kind: string;
  status: string;
  current_node_id: string | null;
  current_thought: string | null;
  wait_reason: string | null;
  created_at: string;
  updated_at: string;
};

type Step = {
  step_id: string;
  agent: string;
  thought: string | null;
  tool: string | null;
  ok: boolean | null;
  created_at: string;
};

export default function RunDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [summary, setSummary] = useState<GoalSummary | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [s, st] = await Promise.all([
          fetch(`/api/goals/${id}`).then((r) => r.json()),
          fetch(`/api/goals/${id}/steps`).then((r) => r.json()),
        ]);
        if (cancelled) return;
        if (s?.error) throw new Error(s.error);
        setSummary(s);
        setSteps(st?.steps ?? []);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    }
    load();
    const t = setInterval(load, 5000);
    return () => { cancelled = true; clearInterval(t); };
  }, [id]);

  if (error) return <main className="p-6"><p className="text-red-600">{error}</p></main>;
  if (!summary) return <main className="p-6">Loading...</main>;

  return (
    <main className="max-w-3xl mx-auto p-6 space-y-6">
      <header>
        <h1 className="text-xl font-semibold">{summary.goal}</h1>
        <div className="text-sm text-gray-600 mt-1">
          {summary.goal_kind} · status:{" "}
          <span className="font-mono">{summary.status}</span>
          {summary.wait_reason && (
            <span className="ml-2 text-amber-700">waiting: {summary.wait_reason}</span>
          )}
        </div>
        {summary.current_thought && (
          <p className="mt-2 text-sm">{summary.current_thought}</p>
        )}
      </header>

      <nav className="flex gap-3 text-sm">
        <Link className="underline" href={`/goalrunner/goals/${id}/plan`}>Plan</Link>
        <Link className="underline" href={`/goalrunner/goals/${id}/cards`}>Cards</Link>
      </nav>

      <section>
        <h2 className="text-base font-semibold mb-2">Recent steps</h2>
        <ol className="space-y-2">
          {steps.map((s) => (
            <li key={s.step_id} className="border rounded p-2 text-sm">
              <div className="font-mono text-xs text-gray-500">
                {s.agent} · {new Date(s.created_at).toLocaleTimeString()}
              </div>
              {s.thought && <div className="mt-1">{s.thought.slice(0, 200)}</div>}
            </li>
          ))}
          {steps.length === 0 && (
            <li className="text-sm text-gray-500">No steps yet — agent is starting.</li>
          )}
        </ol>
      </section>
    </main>
  );
}
