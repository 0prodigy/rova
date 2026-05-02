// Action — button that fires an ActionRef.
//
// Slice 2d ships a stub onAction handler that logs + bubbles to the
// renderer. Slice 2e (`chat-thread`) wires it to the chat rail so an
// `agent_message` ActionRef enqueues an agent run.
"use client";
import * as React from "react";
import type { ActionProps, OnActionHandler } from "./types";

type Props = ActionProps & {
  onAction: OnActionHandler;
};

const KIND_CLASS: Record<ActionProps["kind"], string> = {
  primary: "bg-primary text-primary-foreground hover:opacity-90",
  secondary:
    "border border-border bg-card hover:bg-[var(--bg-3)] text-foreground",
  danger:
    "border border-[var(--red)]/40 bg-[color-mix(in_srgb,var(--red)_10%,transparent)] text-[var(--red)] hover:bg-[color-mix(in_srgb,var(--red)_20%,transparent)]",
};

export function Action({ label, kind, onClick, onAction }: Props) {
  const handleClick = React.useCallback(() => {
    onAction(onClick);
  }, [onAction, onClick]);
  return (
    <button
      type="button"
      onClick={handleClick}
      className={`inline-flex items-center rounded-[2px] px-3 py-1.5 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${KIND_CLASS[kind]}`}
    >
      {label}
    </button>
  );
}
