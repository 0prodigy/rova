// SurfaceLive — client wrapper that subscribes to Realtime patches and
// re-renders <Surface> on each batch. The page route hands it the
// SSR-fetched initial spec and the surface row id.
//
// Event handling per `kind` (matches `system/ui.py::_persist_mutation`
// payload shapes):
//   * replace  — payload IS the new spec; setSpec(payload).
//   * patch    — payload is `{ops: [...]}` (RFC-6902); applyPatch.
//   * set_data — payload is `{data: {...}}`; merge `data` only.
//
// On a version gap (the next event isn't current+1), we refetch
// `ui_surface.current_spec` once. The renderer never sees inconsistent
// state because the hook drains events to applyBatch atomically per
// debounce window.
"use client";
import * as React from "react";
import { applyPatch, type Operation } from "fast-json-patch";
import { createClient } from "@/utils/supabase/client";
import { Surface } from "./Surface";
import { useSurfaceRealtime, type SurfaceEvent } from "./useSurfaceRealtime";
import type { OnActionHandler, SurfaceSpec } from "./types";

type Props = {
  surfaceId: string;
  initialSpec: SurfaceSpec;
  // Slice 2f addition: optional handler for Form submits / Action
  // clicks / Empty.action fires. The renderer (Surface.tsx) was
  // already prop-shaped to receive one; SurfaceLive previously
  // hard-coded a console.log noop. The /g/[goal_id] page now
  // passes a handler that POSTs to /api/chat/[thread_id]/message
  // so HITL Form submits drive run re-dispatch.
  onAction?: OnActionHandler;
};

const noopAction: OnActionHandler = (ref) => {
  console.log("[ui-surface] action fired (stub):", ref);
};

export function SurfaceLive({ surfaceId, initialSpec, onAction }: Props) {
  const [spec, setSpec] = React.useState<SurfaceSpec>(initialSpec);

  // Ref so the realtime hook reads the latest version without
  // re-subscribing on every state change.
  const versionRef = React.useRef<number>(initialSpec.version);
  React.useEffect(() => {
    versionRef.current = spec.version;
  }, [spec.version]);

  const refetch = React.useCallback(async () => {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("ui_surface")
      .select("current_spec, current_version")
      .eq("id", surfaceId)
      .maybeSingle<{ current_spec: SurfaceSpec; current_version: number }>();
    if (error) {
      console.error("[ui-surface] refetch failed:", error.message);
      return;
    }
    if (data) {
      setSpec(data.current_spec);
    }
  }, [surfaceId]);

  const applyBatch = React.useCallback((events: SurfaceEvent[]) => {
    setSpec((prev) => {
      let next = prev;
      for (const evt of events) {
        if (evt.version !== next.version + 1) {
          // Mid-batch gap — bail and let the next refetch resync.
          console.warn(
            `[ui-surface] mid-batch version gap on ${evt.surface_id}: at v${next.version}, got v${evt.version}`,
          );
          return prev;
        }
        next = applyEvent(next, evt);
      }
      return next;
    });
  }, []);

  useSurfaceRealtime(surfaceId, applyBatch, versionRef, refetch);

  return <Surface spec={spec} onAction={onAction ?? noopAction} />;
}

function applyEvent(spec: SurfaceSpec, evt: SurfaceEvent): SurfaceSpec {
  switch (evt.kind) {
    case "replace": {
      // Server already validated the spec; trust the payload.
      const next = evt.payload as SurfaceSpec;
      // Defensive: if version drift somehow exists, prefer the event's
      // version (the engine is the version source of truth).
      return { ...next, version: evt.version };
    }
    case "patch": {
      const ops = (evt.payload as { ops: Operation[] }).ops;
      const result = applyPatch(spec, ops, false, false);
      return { ...result.newDocument, version: evt.version };
    }
    case "set_data": {
      const data = (evt.payload as { data: Record<string, unknown> }).data;
      return { ...spec, data, version: evt.version };
    }
    default:
      // Unknown kind — leave spec untouched, log.
      console.warn("[ui-surface] unknown event kind:", evt.kind);
      return spec;
  }
}
