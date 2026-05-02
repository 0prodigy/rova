// Badge — 11px uppercase pill rounded-[2px] 1px hairline + tinted bg.
// live variant adds the pulse-dot keyframe from globals.css.
import * as React from "react";

type Variant = "success" | "warn" | "error" | "info" | "neutral" | "live";

type Props = {
  variant: Variant;
  children: React.ReactNode;
};

const VARIANT_CLASS: Record<Variant, string> = {
  success:
    "border-[var(--green)]/40 bg-[color-mix(in_srgb,var(--green)_10%,transparent)] text-[var(--green)]",
  warn:
    "border-[var(--amber)]/40 bg-[color-mix(in_srgb,var(--amber)_10%,transparent)] text-[var(--amber)]",
  error:
    "border-[var(--red)]/40 bg-[color-mix(in_srgb,var(--red)_10%,transparent)] text-[var(--red)]",
  info:
    "border-[var(--blue)]/40 bg-[color-mix(in_srgb,var(--blue)_10%,transparent)] text-[var(--blue)]",
  neutral:
    "border-border bg-[var(--bg-3)] text-muted-foreground",
  live:
    "border-[var(--teal)]/40 bg-[color-mix(in_srgb,var(--teal)_10%,transparent)] text-[var(--teal)]",
};

export function Badge({ variant, children }: Props) {
  return (
    <span
      className={[
        "inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-0.5",
        "text-[11px] font-medium uppercase tracking-wide",
        VARIANT_CLASS[variant],
      ].join(" ")}
    >
      {variant === "live" && <span className="pulse-dot" aria-hidden />}
      {children}
    </span>
  );
}
