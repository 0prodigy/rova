"use client";

import { useState, useEffect } from "react";

export type KPI<T> = T | { unavailable_reason: string };

export interface AgentAnalyticsData {
  saves: KPI<number>;
  dwell_s: KPI<number>;
  new_followers: KPI<number>;
  reach: KPI<number>;
  accuracy: KPI<number>;
}

interface UseAgentAnalyticsResult {
  data: AgentAnalyticsData | null;
  loading: boolean;
  error: string | null;
}

export function useAgentAnalytics(): UseAgentAnalyticsResult {
  const [data, setData] = useState<AgentAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchAnalytics() {
      try {
        const res = await fetch("/api/agent/analytics");
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          setError(body.error ?? `Error ${res.status}`);
          return;
        }
        const json = await res.json();
        setData(json);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Network error");
      } finally {
        setLoading(false);
      }
    }

    fetchAnalytics();
  }, []);

  return { data, loading, error };
}
