/**
 * POST /api/jobs/ingest
 *
 * Triggers the same `runIngest` used by the CLI in app/scripts/ingest-jobs.ts.
 * Pulls fresh postings from every Greenhouse / Lever portal listed in the
 * `companies` registry and UPSERTs into `jobs`.
 *
 * Auth: Supabase session (or dev-fallback on localhost) — matches the rest of
 * the jobright route family. Service-role-key-in-body intentionally NOT
 * supported; that pattern is a footgun.
 *
 * The function may run for tens of seconds against ~80 companies. Caller is
 * expected to surface a "running…" state in the UI.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { runIngest } from "../../../../../scripts/ingest-jobs";

export const runtime = "nodejs";
// Increase budget — the per-host 1 req/sec throttle plus ~80 companies means
// the full sweep can take 60–120s in the wild.
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const result = await runIngest();
    return NextResponse.json(result);
  } catch (e) {
    const message = e instanceof Error ? e.message : "ingest failed";
    console.error("[api/jobs/ingest] fatal:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
