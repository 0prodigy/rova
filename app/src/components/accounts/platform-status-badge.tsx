import { CheckCircle, Clock, WifiOff } from "lucide-react";

export type PlatformStatus = "connected" | "disconnected" | "coming_soon";

const STATUS_CONFIG: Record<
  PlatformStatus,
  { label: string; className: string; Icon: React.ElementType }
> = {
  connected: {
    label: "Connected",
    className: "bg-success/10 text-success border-success/20",
    Icon: CheckCircle,
  },
  disconnected: {
    label: "Not connected",
    className: "bg-muted text-muted-foreground border-transparent",
    Icon: WifiOff,
  },
  coming_soon: {
    label: "Coming soon",
    className: "bg-warning/10 text-warning border-warning/20",
    Icon: Clock,
  },
};

interface PlatformStatusBadgeProps {
  status: PlatformStatus;
  handle?: string;
}

export function PlatformStatusBadge({ status, handle }: PlatformStatusBadgeProps) {
  const { label, className, Icon } = STATUS_CONFIG[status];

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium border ${className}`}
    >
      <Icon size={11} />
      {handle && status === "connected" ? (
        <span>@{handle.replace(/^@/, "")}</span>
      ) : (
        <span>{label}</span>
      )}
    </span>
  );
}
