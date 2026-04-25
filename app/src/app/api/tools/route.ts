/**
 * GET /api/tools — proxy to rova-agent /tools (no /api prefix on agent side).
 * Returns {tools: [...]}; the library page accepts either shape.
 */
import { NextRequest, NextResponse } from "next/server";

const AGENT_URL = process.env.ROVA_AGENT_URL ?? "http://localhost:8000";

export async function GET(_req: NextRequest) {
  const r = await fetch(`${AGENT_URL}/tools`);
  const json = await r.json();
  // Agent returns a bare array; wrap as {tools: [...]} for clarity.
  return NextResponse.json(
    Array.isArray(json) ? { tools: json } : json,
    { status: r.status },
  );
}
