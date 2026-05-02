// useSurfaceRealtime — subscribe to per-surface live updates.
//
// Phase 2 Slice 2d / commit 4. Migration 007 added `ui_surface_event` to
// the `supabase_realtime` publication; RLS gates per-user delivery for
// free. We subscribe to INSERTs filtered by `surface_id=eq.<id>` and
// dispatch each event to the caller's `applyEvent` handler.
//
// Design notes (from advisor feedback):
//
//   - The load-bearing invariant is **monotonic version**. If an
//     incoming event's version isn't `currentVersion + 1`, we missed
//     something — refetch the surface row. This single rule covers
//     out-of-order delivery, mid-stream subscription joins, and channel
//     hiccups. No throughput-counter / 50-msg/sec polling fallback
//     gymnastics needed in v1.
//
//   - Debounce at 100 ms (architect plan §2c). Coalesce multiple
//     in-flight events into a single React state update. We still
//     apply them in version order so the user never sees v3 before v2.
//
//   - The hook owns no spec state — it only delivers events. The
//     parent component (SurfaceLive) holds the spec and decides how to
//     mutate it per `kind`. Keeps the hook reusable + testable.
"use client";
import * as React from "react";
import { createClient } from "@/utils/supabase/client";

export type SurfaceEventKind = "replace" | "patch" | "set_data";

export type SurfaceEvent = {
  surface_id: string;
  version: number;
  kind: SurfaceEventKind;
  payload: unknown;
};

const DEBOUNCE_MS = 100;

/**
 * Subscribe to ui_surface_event INSERTs for one surface.
 *
 * `applyBatch(events)` is called once per debounce window with the
 * accumulated events sorted by version. The caller mutates spec state
 * + bails to `onVersionGap` if the first event's version isn't
 * `currentVersionRef.current + 1`.
 *
 * `currentVersionRef` is a ref so the hook re-reads the latest version
 * the parent has applied without re-subscribing on every state change.
 */
export function useSurfaceRealtime(
  surfaceId: string | null | undefined,
  applyBatch: (events: SurfaceEvent[]) => void,
  currentVersionRef: React.RefObject<number>,
  onVersionGap: () => void,
): void {
  React.useEffect(() => {
    if (!surfaceId) return;
    const supabase = createClient();
    const channelName = `surface:${surfaceId}`;
    const buffer: SurfaceEvent[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;

    const flush = () => {
      timer = null;
      if (buffer.length === 0) return;
      // Drain + sort by version. Splice-out so a re-entrancy during
      // applyBatch doesn't lose newly-arrived events.
      const events = buffer.splice(0).sort((a, b) => a.version - b.version);
      const expected = currentVersionRef.current + 1;
      if (events[0].version !== expected) {
        // Version gap — we missed one or more events. Refetch.
        console.warn(
          `[ui-surface] version gap on ${surfaceId}: expected v${expected}, got v${events[0].version}; refetching`,
        );
        onVersionGap();
        return;
      }
      applyBatch(events);
    };

    const schedule = () => {
      if (timer !== null) return;
      timer = setTimeout(flush, DEBOUNCE_MS);
    };

    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "ui_surface_event",
          filter: `surface_id=eq.${surfaceId}`,
        },
        (payload: { new: Record<string, unknown> }) => {
          const row = payload.new;
          const evt: SurfaceEvent = {
            surface_id: String(row.surface_id),
            version: Number(row.version),
            kind: row.kind as SurfaceEventKind,
            payload: row.payload,
          };
          buffer.push(evt);
          schedule();
        },
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error(
            `[ui-surface] realtime channel ${channelName} status: ${status}`,
          );
        }
      });

    return () => {
      if (timer !== null) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
    // currentVersionRef is a ref, not a value; intentionally excluded
    // from deps. applyBatch + onVersionGap are expected to be stable
    // (parent uses useCallback / useRef closures).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surfaceId]);
}
