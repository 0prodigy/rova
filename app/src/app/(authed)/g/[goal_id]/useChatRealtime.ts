// useChatRealtime — subscribe to per-thread chat-message live updates.
//
// Phase 2 Slice 2e / commit 2. Migration 008 added `chat_message` to the
// `supabase_realtime` publication; RLS gates per-user delivery for free.
// We subscribe to INSERTs filtered by `thread_id=eq.<id>` and dispatch
// each row to the caller's `onMessage` handler.
//
// Mirrors the shape of `useSurfaceRealtime` but simpler: chat is
// monotonically append-only (one INSERT per message, no patches), so
// there's no version-gap recovery path needed. Each row is just shipped
// to the parent in arrival order. Optimistic-render dedup (avoiding
// double-render of a freshly-posted user message that the parent
// already pushed into local state) is the parent's responsibility — we
// pass through the row id so it can match.
"use client";
import * as React from "react";
import { createClient } from "@/utils/supabase/client";

export type ChatMessageRow = {
  id: string;
  thread_id: string;
  role: "user" | "agent" | "system" | "tool";
  content: string | null;
  tool_call: Record<string, unknown> | null;
  surface_event_id: string | null;
  run_id: string | null;
  created_at: string;
};

/**
 * Subscribe to chat_message INSERTs for one thread.
 *
 * `onMessage(row)` is invoked once per row delivered. The parent is
 * responsible for de-duping against optimistically-rendered messages
 * by row.id.
 */
export function useChatRealtime(
  threadId: string | null | undefined,
  onMessage: (row: ChatMessageRow) => void,
): void {
  // Stash the latest handler in a ref so we don't re-subscribe on every
  // re-render. Same pattern useSurfaceRealtime uses.
  const handlerRef = React.useRef(onMessage);
  React.useEffect(() => {
    handlerRef.current = onMessage;
  }, [onMessage]);

  React.useEffect(() => {
    if (!threadId) return;
    const supabase = createClient();
    const channelName = `chat:${threadId}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "chat_message",
          filter: `thread_id=eq.${threadId}`,
        },
        (payload: { new: Record<string, unknown> }) => {
          const row = payload.new;
          handlerRef.current({
            id: String(row.id),
            thread_id: String(row.thread_id),
            role: row.role as ChatMessageRow["role"],
            content: (row.content as string | null) ?? null,
            tool_call:
              (row.tool_call as Record<string, unknown> | null) ?? null,
            surface_event_id:
              (row.surface_event_id as string | null) ?? null,
            run_id: (row.run_id as string | null) ?? null,
            created_at: String(row.created_at),
          });
        },
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error(
            `[chat-rail] realtime channel ${channelName} status: ${status}`,
          );
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [threadId]);
}
