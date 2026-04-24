interface TierBadgeProps {
  tier: "launch" | "growth" | "scale" | "free" | string;
}

const TIER_STYLES: Record<string, { color: string; bg: string; border: string }> = {
  launch: {
    color: "var(--teal)",
    bg: "var(--teal-glow)",
    border: "rgba(52,224,187,0.25)",
  },
  growth: {
    color: "var(--amber)",
    bg: "var(--amber-glow)",
    border: "rgba(244,162,58,0.25)",
  },
  scale: {
    color: "var(--violet)",
    bg: "rgba(182,155,255,0.12)",
    border: "rgba(182,155,255,0.25)",
  },
  free: {
    color: "var(--text-3)",
    bg: "var(--bg-3)",
    border: "var(--border-1)",
  },
};

export default function TierBadge({ tier }: TierBadgeProps) {
  const style = TIER_STYLES[tier] ?? TIER_STYLES.free;
  return (
    <span
      className="inline-flex items-center gap-[6px] px-[8px] py-[3px] rounded-full text-[10px] font-semibold uppercase tracking-[0.14em]"
      style={{ color: style.color, background: style.bg, border: `1px solid ${style.border}` }}
    >
      {tier}
    </span>
  );
}
