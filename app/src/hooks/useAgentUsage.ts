"use client";

import { useState, useEffect } from "react";

export interface UsageByDay {
  date: string;
  tokens: number;
  usd: number;
}

export interface UsageByCategory {
  category: string;
  tokens: number;
  usd: number;
}

export interface UsageTotals {
  tokens: number;
  usd: number;
}

export interface AgentUsageData {
  totals: UsageTotals;
  by_day: UsageByDay[];
  by_category?: UsageByCategory[];
}

interface UseAgentUsageResult {
  data: AgentUsageData | null;
  loading: boolean;
  error: string | null;
}

export function useAgentUsage(): UseAgentUsageResult {
  const [data, setData] = useState<AgentUsageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchUsage() {
      try {
        const res = await fetch("/api/agent/usage");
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

    fetchUsage();
  }, []);

  return { data, loading, error };
}
