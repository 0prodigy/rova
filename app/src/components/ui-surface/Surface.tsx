// Surface — the renderer. Walks `spec.root` -> components -> children
// by id reference, dispatching each node through `renderComponent`
// from the catalog registry.
//
// Promise: never blank-screen. Two failure modes are handled inline:
//   1. Spec missing required keys -> render a top-level error card
//      naming the problem.
//   2. A `children`/`body` ref points to an unknown id -> render a
//      single error card in that slot, the rest of the surface
//      continues.
//
// The canonical validator lives server-side in
// `system/component_schema.py`; this file does only the cheapest
// shape checks the renderer needs to defend itself. Anything more
// expensive risks duplicating logic that the agent has already passed.
"use client";
import * as React from "react";
import { renderComponent } from "./index";
import type { OnActionHandler, SurfaceComponent, SurfaceSpec } from "./types";

export type SurfaceProps = {
  spec: SurfaceSpec;
  onAction?: OnActionHandler;
};

function ErrorCard({ message }: { message: string }) {
  return (
    <div
      className="rounded-[2px] border border-[var(--red)]/40 bg-[var(--bg-2)] p-4 text-sm text-[var(--red)]"
      role="alert"
    >
      <div className="font-semibold">Surface render error</div>
      <div className="mt-1">{message}</div>
    </div>
  );
}

function shapeOk(spec: unknown): spec is SurfaceSpec {
  if (!spec || typeof spec !== "object") return false;
  const s = spec as Partial<SurfaceSpec>;
  if (typeof s.id !== "string" || !s.id) return false;
  if (typeof s.version !== "number") return false;
  if (!s.components || typeof s.components !== "object") return false;
  if (typeof s.root !== "string" || !s.root) return false;
  return true;
}

const noopAction: OnActionHandler = (ref) => {
  // Slice 2d stub. 2e wires this through the chat rail.
  if (typeof window !== "undefined") {
    console.log("[ui-surface] action fired (stub):", ref);
  }
};

export function Surface({ spec, onAction = noopAction }: SurfaceProps) {
  // Defensive shape-check first.
  if (!shapeOk(spec)) {
    return (
      <ErrorCard message="Spec is missing required fields (id/version/components/root)." />
    );
  }
  if (!spec.components[spec.root]) {
    return (
      <ErrorCard
        message={`Spec root id "${spec.root}" does not exist in components.`}
      />
    );
  }

  const renderById = (id: string): React.ReactNode => {
    const component = spec.components[id] as SurfaceComponent | undefined;
    if (!component) {
      return (
        <ErrorCard
          key={id}
          message={`Missing component reference "${id}" — likely a stale child id after a patch.`}
        />
      );
    }
    return (
      <React.Fragment key={id}>
        {renderComponent(id, component, renderById, onAction)}
      </React.Fragment>
    );
  };

  return <div className="space-y-4">{renderById(spec.root)}</div>;
}
