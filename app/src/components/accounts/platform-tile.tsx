"use client";

import React from "react";
import { Loader2, Link2, Unlink, Bell, RefreshCw } from "lucide-react";
import type { PlatformCapabilities } from "@/lib/platform-capabilities";

/**
 * Minimal connected-account shape for P0 copy-content mode.
 * Full platform adapter tiles land in P5 (ADR-021, ADR-031).
 */
export interface ConnectedAccount {
  id: string;
  platform: string;
  username?: string;
  displayName?: string;
}
import { PlatformStatusBadge } from "./platform-status-badge";
import { CapabilityIcons } from "./capability-icons";

// ---------------------------------------------------------------------------
// Platform logo map — text-based coloured icons until brief 21 ships SVG assets
// ---------------------------------------------------------------------------

const PLATFORM_COLORS: Record<string, string> = {
  linkedin: "#0A66C2",
  instagram: "#E1306C",
  twitter: "#1DA1F2",
  facebook: "#1877F2",
  tiktok: "#010101",
  youtube: "#FF0000",
  pinterest: "#E60023",
  threads: "#000000",
  bluesky: "#0085FF",
  reddit: "#FF4500",
  snapchat: "#FFFC00",
  telegram: "#26A5E4",
  whatsapp: "#25D366",
  google_business: "#4285F4",
};

const PLATFORM_INITIALS: Record<string, string> = {
  linkedin: "in",
  instagram: "IG",
  twitter: "X",
  facebook: "f",
  tiktok: "TT",
  youtube: "YT",
  pinterest: "P",
  threads: "Th",
  bluesky: "BS",
  reddit: "r/",
  snapchat: "SC",
  telegram: "TG",
  whatsapp: "WA",
  google_business: "G",
};

function PlatformLogo({ platformId }: { platformId: string }) {
  const bg = PLATFORM_COLORS[platformId] ?? "#6b7280";
  const initials = PLATFORM_INITIALS[platformId] ?? platformId.slice(0, 2).toUpperCase();

  return (
    <div
      className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-xs flex-shrink-0"
      style={{ backgroundColor: bg }}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tile props
// ---------------------------------------------------------------------------

export interface PlatformTileProps {
  platform: PlatformCapabilities;
  /** Connected account if present (undefined = not connected). P5 will enrich this. */
  connectedAccount?: ConnectedAccount;
  /** Whether a connect operation is in progress for this tile */
  connecting?: boolean;
  /** Whether a disconnect operation is in progress for this tile */
  disconnecting?: boolean;
  /** Whether a sync/health-refresh is in progress for this tile */
  syncing?: boolean;

  onConnect: (platformId: string) => void;
  onDisconnect: (account: ConnectedAccount) => void;
  onSync: (platformId: string) => void;
  onNotify: (platformId: string) => void;
}

// ---------------------------------------------------------------------------
// Tile
// ---------------------------------------------------------------------------

export function PlatformTile({
  platform,
  connectedAccount,
  connecting = false,
  disconnecting = false,
  syncing = false,
  onConnect,
  onDisconnect,
  onSync,
  onNotify,
}: PlatformTileProps): React.JSX.Element {
  const isConnected = !!connectedAccount;
  const status = platform.comingSoon
    ? "coming_soon"
    : isConnected
    ? "connected"
    : "disconnected";

  const handle = connectedAccount?.username ?? connectedAccount?.displayName;

  return (
    <div
      className={`relative flex flex-col gap-3 rounded-2xl p-4 border transition-all duration-200
        ${
          platform.comingSoon
            ? "border-white/[0.06] bg-white/[0.02] opacity-75"
            : isConnected
            ? "border-primary/20 bg-white/[0.04] shadow-sm shadow-primary/5"
            : "border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.05]"
        }`}
      data-platform={platform.id}
    >
      {/* Header row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3">
          <PlatformLogo platformId={platform.id} />
          <div>
            <p className="font-semibold text-sm leading-tight">{platform.displayName}</p>
            <div className="mt-1">
              <PlatformStatusBadge status={status} handle={handle} />
            </div>
          </div>
        </div>

        {/* Refresh health — connected + live tiles only */}
        {isConnected && !platform.comingSoon && (
          <button
            onClick={() => onSync(platform.id)}
            disabled={syncing}
            title="Refresh account health"
            aria-label="Refresh account health"
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50 flex-shrink-0"
          >
            {syncing ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <RefreshCw size={13} />
            )}
          </button>
        )}
      </div>

      {/* Capability chips */}
      <CapabilityIcons
        capabilities={platform.capabilities}
        dimmed={platform.comingSoon}
      />

      {/* Action button */}
      <div className="mt-auto pt-1">
        {platform.comingSoon ? (
          <button
            onClick={() => onNotify(platform.id)}
            className="w-full flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium border border-warning/20 bg-warning/5 text-warning hover:bg-warning/10 transition-colors"
            title="Adapter launching soon — join waitlist"
            aria-label={`Notify me when ${platform.displayName} launches`}
          >
            <Bell size={12} />
            Notify me
          </button>
        ) : isConnected ? (
          <button
            onClick={() => onDisconnect(connectedAccount!)}
            disabled={disconnecting}
            className="w-full flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium border border-danger/20 bg-danger/5 text-danger hover:bg-danger/10 transition-colors disabled:opacity-50 disabled:pointer-events-none"
            aria-label={`Disconnect ${platform.displayName}`}
          >
            {disconnecting ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <Unlink size={12} />
            )}
            Disconnect
          </button>
        ) : (
          <button
            onClick={() => onConnect(platform.id)}
            disabled={connecting}
            className="w-full flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 transition-colors disabled:opacity-50 disabled:pointer-events-none"
            aria-label={`Connect ${platform.displayName}`}
          >
            {connecting ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <Link2 size={12} />
            )}
            Connect
          </button>
        )}
      </div>
    </div>
  );
}
