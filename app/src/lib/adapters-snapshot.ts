/**
 * Static snapshot of the adapter capability matrix.
 *
 * `GET /api/adapters` tries to fetch live data from rova-agent
 * `GET /adapters/capabilities` (brief 21). If rova-agent is down or
 * ROVA_AGENT_URL is not set, this snapshot is returned instead so the
 * accounts page always renders.
 *
 * Derived from `lib/platform-capabilities.ts`. Keep in sync manually
 * until brief 21 ships the live endpoint.
 */

import { PLATFORM_REGISTRY } from "@/lib/platform-capabilities";

/** Shape returned by GET /api/adapters */
export interface AdaptersResponse {
  platforms: AdapterPlatform[];
  source: "live" | "snapshot";
  cachedAt?: string;
}

export interface AdapterCapability {
  live: boolean;
  label: string;
  provider: string;
  cost_tier: string;
}

export interface AdapterPlatform {
  id: string;
  displayName: string;
  live: boolean;
  comingSoon: boolean;
  capabilities: Record<string, AdapterCapability>;
  rateLimits?: Record<string, number>;
}

export function buildSnapshotResponse(): AdaptersResponse {
  return {
    platforms: PLATFORM_REGISTRY.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      live: p.live,
      comingSoon: p.comingSoon,
      // CapabilityMeta is structurally identical to AdapterCapability — safe cast
      capabilities: p.capabilities as Record<string, AdapterCapability>,
      rateLimits: p.rateLimits,
    })),
    source: "snapshot",
    cachedAt: new Date().toISOString(),
  };
}
