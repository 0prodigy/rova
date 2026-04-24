/**
 * GET /api/adapters
 *
 * Returns the platform capability matrix. Tries to fetch live data from the
 * rova-agent capability registry (brief 21). Falls back to the static
 * snapshot so the accounts page always renders even if rova-agent is down.
 *
 * Cache: 10 minutes (Next.js fetch cache via revalidate).
 */

import { NextResponse } from "next/server";
import { buildSnapshotResponse, type AdaptersResponse } from "@/lib/adapters-snapshot";

const ROVA_AGENT_URL = process.env.ROVA_AGENT_URL;
const CACHE_SECONDS = 600;

export const revalidate = 600;

export async function GET(): Promise<NextResponse<AdaptersResponse>> {
  // If rova-agent is configured, try fetching live capability data.
  if (ROVA_AGENT_URL) {
    try {
      const res = await fetch(`${ROVA_AGENT_URL}/adapters/capabilities`, {
        next: { revalidate: CACHE_SECONDS },
        headers: { Accept: "application/json" },
      });

      if (res.ok) {
        const data = (await res.json()) as AdaptersResponse;
        return NextResponse.json({ ...data, source: "live" as const });
      }
    } catch {
      // rova-agent unreachable — fall through to snapshot
    }
  }

  // Fallback: static snapshot derived from platform-capabilities.ts
  return NextResponse.json(buildSnapshotResponse());
}
