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
  primary:
    "bg-blue-600 text-white hover:bg-blue-700 focus-visible:outline-blue-600",
  secondary:
    "bg-white text-gray-900 ring-1 ring-inset ring-gray-300 hover:bg-gray-50",
  danger:
    "bg-red-600 text-white hover:bg-red-700 focus-visible:outline-red-600",
};

export function Action({ label, kind, onClick, onAction }: Props) {
  const handleClick = React.useCallback(() => {
    onAction(onClick);
  }, [onAction, onClick]);
  return (
    <button
      type="button"
      onClick={handleClick}
      className={`inline-flex items-center rounded-md px-3 py-1.5 text-sm font-medium shadow-sm transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${KIND_CLASS[kind]}`}
    >
      {label}
    </button>
  );
}
