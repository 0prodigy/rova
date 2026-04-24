"use client";

import {
  FileText,
  MessageSquare,
  MessageCircle,
  UserPlus,
  BarChart2,
  Search,
} from "lucide-react";
import type { Capability, CapabilityMeta } from "@/lib/platform-capabilities";

const CAPABILITY_ICONS: Record<Capability, React.ElementType> = {
  posts: FileText,
  comments: MessageSquare,
  dms: MessageCircle,
  follow: UserPlus,
  analytics: BarChart2,
  search: Search,
};

interface CapabilityChipProps {
  capability: Capability;
  meta: CapabilityMeta;
  /** When true, shows the chip greyed out (platform coming soon) */
  dimmed?: boolean;
}

export function CapabilityChip({ capability, meta, dimmed = false }: CapabilityChipProps) {
  const Icon = CAPABILITY_ICONS[capability];
  const title = `${meta.label} — ${meta.provider}`;

  return (
    <span
      title={title}
      aria-label={title}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium border transition-colors
        ${
          dimmed
            ? "border-white/10 bg-white/[0.02] text-white/25"
            : meta.live
            ? "border-primary/20 bg-primary/10 text-primary"
            : "border-white/10 bg-white/[0.03] text-white/40"
        }`}
    >
      <Icon size={10} />
      <span>{meta.label.split(" ")[0]}</span>
    </span>
  );
}

interface CapabilityIconsProps {
  capabilities: Partial<Record<Capability, CapabilityMeta>>;
  dimmed?: boolean;
}

export function CapabilityIcons({ capabilities, dimmed = false }: CapabilityIconsProps) {
  const entries = Object.entries(capabilities) as [Capability, CapabilityMeta][];
  if (entries.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1 mt-2">
      {entries.map(([cap, meta]) => (
        <CapabilityChip key={cap} capability={cap} meta={meta} dimmed={dimmed} />
      ))}
    </div>
  );
}
