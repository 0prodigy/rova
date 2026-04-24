"use client";

interface AgentStatusPillProps {
  status?: "active" | "idle" | "error";
  label?: string;
}

const STATUS_CONFIG = {
  active: {
    color: "var(--teal)",
    bg: "var(--teal-glow)",
    border: "rgba(52,224,187,0.25)",
    dot: true,
  },
  idle: {
    color: "var(--text-3)",
    bg: "var(--bg-3)",
    border: "var(--border-1)",
    dot: false,
  },
  error: {
    color: "var(--red)",
    bg: "rgba(248,113,113,0.12)",
    border: "rgba(248,113,113,0.25)",
    dot: false,
  },
};

export default function AgentStatusPill({
  status = "idle",
  label,
}: AgentStatusPillProps) {
  const cfg = STATUS_CONFIG[status];
  const text = label ?? (status === "active" ? "Agent active" : status === "error" ? "Agent error" : "Agent idle");

  return (
    <span
      className="inline-flex items-center gap-[6px] px-[8px] py-[3px] rounded-full text-[10px] font-semibold uppercase tracking-[0.14em]"
      style={{ color: cfg.color, background: cfg.bg, border: `1px solid ${cfg.border}` }}
    >
      {cfg.dot && <span className="pulse-dot" style={{ width: 6, height: 6 }} />}
      {text}
    </span>
  );
}
