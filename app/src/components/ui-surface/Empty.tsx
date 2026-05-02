// Empty — activation / no-data state. Optional ActionRef on a CTA.
"use client";
import * as React from "react";
import type { EmptyProps, OnActionHandler } from "./types";

type Props = EmptyProps & {
  onAction: OnActionHandler;
};

export function Empty({ title, body, action, onAction }: Props) {
  const handleClick = React.useCallback(() => {
    if (action) onAction(action);
  }, [onAction, action]);
  return (
    <div className="rounded-[2px] border border-dashed border-border p-6 text-center">
      <div className="text-sm font-semibold text-foreground">{title}</div>
      {body ? <p className="mt-1 text-sm text-muted-foreground">{body}</p> : null}
      {action ? (
        <button
          type="button"
          onClick={handleClick}
          className="mt-3 inline-flex items-center rounded-[2px] bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          {action.kind === "agent_message" ? "Continue" : action.name}
        </button>
      ) : null}
    </div>
  );
}
