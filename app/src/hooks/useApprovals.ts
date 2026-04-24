"use client";

/**
 * useApprovals — client hook for the approval queue.
 *
 * Features:
 *  - Fetches pending items via GET /api/agent/approvals
 *  - Polls every 5s when polling=true
 *  - approve(id, run_id)       -> POST .../approve
 *  - reject(id, run_id, reason) -> POST .../reject
 *  - edit(id, newPayload, note) -> PATCH .../edit
 *  - markSent(id, run_id)      -> POST .../mark-sent  (deeplink confirm)
 *  - bulkApprove(ids)          -> parallel approve calls
 *  - bulkReject(ids, reason)   -> parallel reject calls
 *  - pendingCount              -> number (for sidebar badge)
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useApi } from "./useApi";

export interface ApprovalItem {
  id: string;
  run_id: string | null;
  step_id: string | null;
  action_type:
    | "linkedin_comment"
    | "linkedin_connect_deeplink"
    | "linkedin_dm"
    | "instagram_comment"
    | "instagram_follow"
    | "instagram_dm"
    | "post_publish"
    | string;
  status: "pending" | "approved" | "rejected" | "sent" | "failed" | "expired" | "auto_approved";
  draft_content: string;
  platform: string;
  target_handle: string | null;
  target_url: string | null;
  reasoning: string | null;
  action_payload: Record<string, unknown>;
  platform_result: Record<string, unknown> | null;
  expires_at: string | null;
  created_at: string;
  reviewed_at: string | null;
  reviewer_note: string | null;
}

interface UseApprovalsOptions {
  status?: string;
  platform?: string;
  run_id?: string;
  polling?: boolean;
  pollIntervalMs?: number;
}

export function useApprovals(opts: UseApprovalsOptions = {}) {
  const {
    status = "pending",
    platform,
    run_id,
    polling = false,
    pollIntervalMs = 5000,
  } = opts;

  const { apiCall } = useApi();

  const [items, setItems] = useState<ApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const buildUrl = useCallback(() => {
    const p = new URLSearchParams({ status });
    if (platform) p.set("platform", platform);
    if (run_id) p.set("run_id", run_id);
    return `/api/agent/approvals?${p.toString()}`;
  }, [status, platform, run_id]);

  const fetchItems = useCallback(async () => {
    try {
      const data = await apiCall<{ items: ApprovalItem[] }>(buildUrl());
      setItems(data.items);
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to fetch");
    } finally {
      setLoading(false);
    }
  }, [apiCall, buildUrl]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  useEffect(() => {
    if (!polling) return;
    intervalRef.current = setInterval(fetchItems, pollIntervalMs);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [polling, pollIntervalMs, fetchItems]);

  const approve = useCallback(
    async (id: string, runId?: string | null, decidedBy: "user" | "auto" = "user") => {
      await apiCall(`/api/agent/approvals/${id}/approve`, {
        method: "POST",
        body: JSON.stringify({ run_id: runId ?? null, decided_by: decidedBy }),
      });
      setItems((prev) => prev.filter((x) => x.id !== id));
    },
    [apiCall]
  );

  const reject = useCallback(
    async (id: string, runId?: string | null, reason?: string) => {
      await apiCall(`/api/agent/approvals/${id}/reject`, {
        method: "POST",
        body: JSON.stringify({ run_id: runId ?? null, reason }),
      });
      setItems((prev) => prev.filter((x) => x.id !== id));
    },
    [apiCall]
  );

  const edit = useCallback(
    async (id: string, newPayload: string, correctionNote?: string) => {
      await apiCall(`/api/agent/approvals/${id}/edit`, {
        method: "PATCH",
        body: JSON.stringify({ new_payload: newPayload, correction_note: correctionNote }),
      });
      setItems((prev) => prev.filter((x) => x.id !== id));
    },
    [apiCall]
  );

  const markSent = useCallback(
    async (id: string, runId?: string | null) => {
      await apiCall(`/api/agent/approvals/${id}/mark-sent`, {
        method: "POST",
        body: JSON.stringify({ run_id: runId ?? null }),
      });
      setItems((prev) => prev.filter((x) => x.id !== id));
    },
    [apiCall]
  );

  const bulkApprove = useCallback(
    async (ids: Array<{ id: string; run_id?: string | null }>) => {
      await Promise.all(ids.map(({ id, run_id: r }) => approve(id, r ?? null)));
    },
    [approve]
  );

  const bulkReject = useCallback(
    async (ids: Array<{ id: string; run_id?: string | null }>, reason?: string) => {
      await Promise.all(ids.map(({ id, run_id: r }) => reject(id, r ?? null, reason)));
    },
    [reject]
  );

  const pendingCount = items.filter((x) => x.status === "pending").length;

  return {
    items,
    loading,
    error,
    refetch: fetchItems,
    approve,
    reject,
    edit,
    markSent,
    bulkApprove,
    bulkReject,
    pendingCount,
  };
}

/**
 * Lightweight hook for sidebar badge — fetches count only, polls every 10s.
 */
export function useApprovalCount() {
  const { apiCall } = useApi();
  const [count, setCount] = useState<number>(0);

  useEffect(() => {
    const fetchCount = async () => {
      try {
        const data = await apiCall<{ count: number }>(
          "/api/agent/approvals?status=pending&count=only"
        );
        setCount(data.count);
      } catch {
        // Silently ignore — badge is cosmetic
      }
    };

    fetchCount();
    const id = setInterval(fetchCount, 10_000);
    return () => clearInterval(id);
  }, [apiCall]);

  return count;
}
