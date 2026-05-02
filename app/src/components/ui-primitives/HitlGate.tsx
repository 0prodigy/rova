// HitlGate — amber banner with Approve/Reject/Edit buttons + shortcut hints.
// bg-[var(--amber)]/10 border border-[var(--amber)]/40 text-foreground p-3 rounded-[2px]
import * as React from "react";
import { Diff } from "./Diff";

type Props = {
  prompt: string;
  diff?: { original: string; tailored: string };
  onApprove: () => void;
  onReject: () => void;
  onEdit: () => void;
};

export function HitlGate({ prompt, diff, onApprove, onReject, onEdit }: Props) {
  // Keyboard shortcuts: ↵ = approve, ⌫ = reject, E = edit
  React.useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Only fire if not inside an input/textarea
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      if (e.key === "Enter") onApprove();
      else if (e.key === "Backspace") onReject();
      else if (e.key === "e" || e.key === "E") onEdit();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onApprove, onReject, onEdit]);

  return (
    <div
      className="rounded-[2px] p-3 text-foreground"
      style={{
        background: "color-mix(in srgb, var(--amber) 10%, transparent)",
        border: "1px solid color-mix(in srgb, var(--amber) 40%, transparent)",
      }}
      role="alert"
      aria-label="Human-in-the-loop approval required"
    >
      <div className="mb-2 text-sm font-medium text-[var(--amber)]">
        Approval required
      </div>
      <p className="mb-3 text-sm text-foreground whitespace-pre-wrap">{prompt}</p>

      {diff && (
        <div className="mb-3">
          <Diff original={diff.original} tailored={diff.tailored} mode="unified" />
        </div>
      )}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onApprove}
          className="flex items-center gap-1.5 rounded-[2px] border border-[var(--teal)]/40 bg-[color-mix(in_srgb,var(--teal)_10%,transparent)] px-3 py-1.5 text-xs font-medium text-[var(--teal)] transition-colors hover:bg-[color-mix(in_srgb,var(--teal)_20%,transparent)]"
        >
          Approve
          <kbd className="rounded border border-[var(--teal)]/30 px-1 font-mono text-[10px] opacity-70">
            ↵
          </kbd>
        </button>
        <button
          type="button"
          onClick={onReject}
          className="flex items-center gap-1.5 rounded-[2px] border border-[var(--red)]/40 bg-[color-mix(in_srgb,var(--red)_10%,transparent)] px-3 py-1.5 text-xs font-medium text-[var(--red)] transition-colors hover:bg-[color-mix(in_srgb,var(--red)_20%,transparent)]"
        >
          Reject
          <kbd className="rounded border border-[var(--red)]/30 px-1 font-mono text-[10px] opacity-70">
            ⌫
          </kbd>
        </button>
        <button
          type="button"
          onClick={onEdit}
          className="flex items-center gap-1.5 rounded-[2px] border border-border bg-[var(--bg-3)] px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-[var(--bg-4)]"
        >
          Edit
          <kbd className="rounded border border-border px-1 font-mono text-[10px] text-muted-foreground">
            E
          </kbd>
        </button>
      </div>
    </div>
  );
}
