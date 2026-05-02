// Status — pill indicating run state, ATS bracket, severity, etc.
import type { StatusProps } from "./types";

const KIND_CLASS: Record<StatusProps["kind"], string> = {
  success:
    "border-[var(--green)]/40 bg-[color-mix(in_srgb,var(--green)_10%,transparent)] text-[var(--green)]",
  warning:
    "border-[var(--amber)]/40 bg-[color-mix(in_srgb,var(--amber)_10%,transparent)] text-[var(--amber)]",
  error:
    "border-[var(--red)]/40 bg-[color-mix(in_srgb,var(--red)_10%,transparent)] text-[var(--red)]",
  info:
    "border-[var(--blue)]/40 bg-[color-mix(in_srgb,var(--blue)_10%,transparent)] text-[var(--blue)]",
  pending: "border-border bg-[var(--bg-3)] text-muted-foreground",
};

export function Status({ label, kind }: StatusProps) {
  return (
    <span
      className={`inline-flex items-center rounded-[2px] border px-2.5 py-0.5 text-xs font-medium ${KIND_CLASS[kind]}`}
    >
      {label}
    </span>
  );
}
