"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

type Node = {
  id: string;
  agent: string;
  intent: string;
  depends_on: string[];
  status: "pending" | "running" | "done" | "failed" | "partial";
};

const COLORS: Record<Node["status"], string> = {
  pending: "bg-gray-200 text-gray-700",
  running: "bg-blue-200 text-blue-800",
  done: "bg-green-200 text-green-800",
  failed: "bg-red-200 text-red-800",
  partial: "bg-amber-200 text-amber-800",
};

export default function PlanPage() {
  const { id } = useParams<{ id: string }>();
  const [plan, setPlan] = useState<Node[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const r = await fetch(`/api/goals/${id}/plan`);
        const j = await r.json();
        if (cancelled) return;
        setPlan(j.plan ?? []);
        setCurrent(j.current_node_id ?? null);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    }
    load();
    const t = setInterval(load, 5000);
    return () => { cancelled = true; clearInterval(t); };
  }, [id]);

  if (error) return <main className="p-6"><p className="text-red-600">{error}</p></main>;

  return (
    <main className="max-w-3xl mx-auto p-6 space-y-4">
      <h1 className="text-xl font-semibold">Plan</h1>
      {plan.length === 0 ? (
        <p className="text-sm text-gray-500">Plan not yet emitted.</p>
      ) : (
        <ul className="space-y-2">
          {plan.map((n) => (
            <li key={n.id} className={`border rounded p-3 ${n.id === current ? "ring-2 ring-blue-500" : ""}`}>
              <div className="flex items-center justify-between text-sm">
                <span className="font-mono">{n.id}</span>
                <span className={`px-2 py-0.5 rounded text-xs ${COLORS[n.status] ?? COLORS.pending}`}>
                  {n.status}
                </span>
              </div>
              <div className="mt-1 text-sm">
                <span className="font-semibold">{n.agent}:</span> {n.intent}
              </div>
              {n.depends_on.length > 0 && (
                <div className="text-xs text-gray-500 mt-1">
                  depends_on: {n.depends_on.join(", ")}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
