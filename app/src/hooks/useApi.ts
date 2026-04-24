"use client";

import { useCallback } from "react";
import { useUser } from "./useUser";

interface ApiCallOptions extends RequestInit {
  /** Skip JSON parsing and return raw Response */
  raw?: boolean;
}

export function useApi() {
  const { user, loading } = useUser();

  const apiCall = useCallback(
    async <T = unknown>(url: string, options: ApiCallOptions = {}): Promise<T> => {
      const { raw, headers: customHeaders, ...fetchOptions } = options;

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(customHeaders as Record<string, string>),
      };

      if (user?.id) {
        headers["x-user-id"] = user.id;
      }

      const res = await fetch(url, {
        ...fetchOptions,
        headers,
      });

      if (raw) return res as unknown as T;

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `API error: ${res.status}`);
      }

      return res.json();
    },
    [user?.id]
  );

  return { apiCall, user, loading };
}
