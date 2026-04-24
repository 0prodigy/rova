"use client";

/**
 * useActionCenter — client hook for the Action Center (HITL inbound questions).
 *
 * Features:
 *  - Fetches pending items via GET /api/action-center/questions
 *  - Polls every 5s when polling=true
 *  - answer(id, value, note?)  -> POST .../answer
 *  - skip(id, reason?)         -> POST .../skip
 *  - pendingCount              -> number (for sidebar badge)
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useApi } from "./useApi";

export interface QuestionOption {
  value: string;
  label: string;
}

export interface AgentQuestion {
  id: string;
  run_id: string;
  step_id: string | null;
  question_text: string;
  reasoning: string | null;
  options: QuestionOption[];
  answer_value: string | null;
  answer_note: string | null;
  status:
    | "pending"
    | "answered"
    | "skipped"
    | "expired"
    | "cancelled";
  expires_at: string | null;
  created_at: string;
  answered_at: string | null;
  context: Record<string, unknown>;
}

interface UseActionCenterOptions {
  status?: string;
  run_id?: string;
  polling?: boolean;
  pollIntervalMs?: number;
}

export function useActionCenter(opts: UseActionCenterOptions = {}) {
  const {
    status = "pending",
    run_id,
    polling = false,
    pollIntervalMs = 5000,
  } = opts;

  const { apiCall } = useApi();

  const [items, setItems] = useState<AgentQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const buildUrl = useCallback(() => {
    const p = new URLSearchParams({ status });
    if (run_id) p.set("run_id", run_id);
    return `/api/action-center/questions?${p.toString()}`;
  }, [status, run_id]);

  const fetchItems = useCallback(async () => {
    try {
      const body = await apiCall<{ items: AgentQuestion[] }>(buildUrl());
      setItems(body.items ?? []);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiCall, buildUrl]);

  useEffect(() => {
    fetchItems();
    if (polling) {
      intervalRef.current = setInterval(fetchItems, pollIntervalMs);
      return () => {
        if (intervalRef.current) clearInterval(intervalRef.current);
      };
    }
  }, [fetchItems, polling, pollIntervalMs]);

  const answer = useCallback(
    async (id: string, answer_value: string, answer_note?: string) => {
      const result = await apiCall<{
        question_id: string;
        status: string;
        dispatched: boolean;
      }>(`/api/action-center/questions/${id}/answer`, {
        method: "POST",
        body: JSON.stringify({ answer_value, answer_note }),
      });
      setItems((prev) => prev.filter((q) => q.id !== id));
      return result;
    },
    [apiCall]
  );

  const skip = useCallback(
    async (id: string, reason?: string) => {
      const result = await apiCall<{
        question_id: string;
        status: string;
        dispatched: boolean;
      }>(`/api/action-center/questions/${id}/skip`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      setItems((prev) => prev.filter((q) => q.id !== id));
      return result;
    },
    [apiCall]
  );

  return {
    items,
    loading,
    error,
    pendingCount: items.filter((q) => q.status === "pending").length,
    answer,
    skip,
    refetch: fetchItems,
  };
}

/** Thin hook for places that only need the badge count. */
export function useActionCenterCount(pollIntervalMs = 15000): number {
  const { apiCall } = useApi();
  const [count, setCount] = useState(0);

  useEffect(() => {
    let stopped = false;
    const fetchCount = async () => {
      try {
        const body = await apiCall<{ count: number }>(
          "/api/action-center/questions?status=pending&count=only"
        );
        if (!stopped) setCount(body.count ?? 0);
      } catch {
        /* ignore */
      }
    };
    fetchCount();
    const interval = setInterval(fetchCount, pollIntervalMs);
    return () => {
      stopped = true;
      clearInterval(interval);
    };
  }, [apiCall, pollIntervalMs]);

  return count;
}
