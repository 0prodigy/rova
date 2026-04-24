"use client";

import { useState, useEffect, useRef } from "react";

export interface AgentObservation {
  id: string;
  run_id: string | null;
  goal_id: string | null;
  kind: "thought" | "action" | "outcome" | string;
  node_id: string | null;
  thought: string | null;
  action: string | null;
  outcome: Record<string, unknown> | string | null;
  tokens_used: number | null;
  cost_usd: number | null;
  confidence: string | null;
  platform: string | null;
  created_at: string;
}

interface UseAgentObservationsOptions {
  runId?: string;
  goalId?: string;
  limit?: number;
}

interface UseAgentObservationsResult {
  data: AgentObservation[];
  loading: boolean;
  error: string | null;
}

export function useAgentObservations(
  opts: UseAgentObservationsOptions = {}
): UseAgentObservationsResult {
  const [data, setData] = useState<AgentObservation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const params = new URLSearchParams();
    if (opts.runId) params.set("run_id", opts.runId);
    if (opts.goalId) params.set("goal_id", opts.goalId);
    if (opts.limit != null) params.set("limit", String(opts.limit));
    const url = `/api/agent/observations?${params.toString()}`;

    async function fetchData() {
      try {
        const res = await fetch(url);
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          setError(body.error ?? `Error ${res.status}`);
          return;
        }
        const json = await res.json();
        setData(json.observations ?? []);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Network error");
      } finally {
        setLoading(false);
      }
    }

    fetchData();
    intervalRef.current = setInterval(fetchData, 5000);

    return () => {
      if (intervalRef.current != null) clearInterval(intervalRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts.runId, opts.goalId, opts.limit]);

  return { data, loading, error };
}
