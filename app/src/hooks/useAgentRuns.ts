"use client";

import { useState, useEffect } from "react";

export interface AgentRun {
  id: string;
  goal_id: string | null;
  status: string;
  started_at: string | null;
  ended_at: string | null;
  tokens_used: number | null;
  cost_usd: number | null;
  error_message: string | null;
  created_at: string;
}

export interface AgentRunDetail extends AgentRun {
  observation_count: number;
}

interface UseAgentRunsResult {
  data: AgentRun[];
  loading: boolean;
  error: string | null;
}

export function useAgentRuns(): UseAgentRunsResult {
  const [data, setData] = useState<AgentRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchRuns() {
      try {
        const res = await fetch("/api/agent/runs");
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          setError(body.error ?? `Error ${res.status}`);
          return;
        }
        const json = await res.json();
        setData(json.runs ?? []);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Network error");
      } finally {
        setLoading(false);
      }
    }

    fetchRuns();
  }, []);

  return { data, loading, error };
}

interface UseAgentRunResult {
  data: AgentRunDetail | null;
  loading: boolean;
  error: string | null;
}

export function useAgentRun(id: string): UseAgentRunResult {
  const [data, setData] = useState<AgentRunDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchRun() {
      try {
        const res = await fetch(`/api/agent/runs/${encodeURIComponent(id)}`);
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          setError(body.error ?? `Error ${res.status}`);
          return;
        }
        const json = await res.json();
        setData(json.run ?? null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Network error");
      } finally {
        setLoading(false);
      }
    }

    fetchRun();
  }, [id]);

  return { data, loading, error };
}
