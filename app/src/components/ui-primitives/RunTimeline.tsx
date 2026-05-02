// RunTimeline — vertical step list. Each step: 8px dot (color by state)
// + 1px vertical connector + label + mono timestamp.
import * as React from "react";

export type StepState =
  | "queued"
  | "running"
  | "tool_call"
  | "result"
  | "hitl_needed"
  | "error";

export type TimelineStep = {
  id: string;
  label: string;
  state: StepState;
  timestamp?: string;
};

type Props = {
  steps: TimelineStep[];
  emptyLabel?: string;
};

const DOT_CLASS: Record<StepState, string> = {
  queued: "bg-[var(--text-4)]",
  running: "bg-[var(--teal)] pulse-dot",
  tool_call: "bg-[var(--blue)]",
  result: "bg-[var(--green)]",
  hitl_needed: "bg-[var(--amber)]",
  error: "bg-[var(--red)]",
};

export function RunTimeline({ steps, emptyLabel = "No events yet" }: Props) {
  if (steps.length === 0) {
    return (
      <div className="py-4 text-center text-xs text-muted-foreground">
        {emptyLabel}
      </div>
    );
  }

  return (
    <ol className="space-y-0">
      {steps.map((step, i) => {
        const isLast = i === steps.length - 1;
        return (
          <li key={step.id} className="flex gap-3">
            {/* Dot + connector column */}
            <div className="flex flex-col items-center">
              <span
                className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${DOT_CLASS[step.state]}`}
                aria-hidden
              />
              {!isLast && (
                <span
                  className="mt-1 flex-1 w-px"
                  style={{ background: "var(--border-1)", minHeight: 16 }}
                  aria-hidden
                />
              )}
            </div>
            {/* Label + timestamp */}
            <div className={`pb-3 ${isLast ? "" : ""}`}>
              <div className="text-xs font-medium text-foreground leading-tight">
                {step.label}
              </div>
              {step.timestamp && (
                <div className="mt-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                  {step.timestamp}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
