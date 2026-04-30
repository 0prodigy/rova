/**
 * POST /api/goals/start — proxy to rova-agent /api/goals/start with user_id
 * injected from Supabase session (or dev fallback for localhost dev).
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";

const AGENT_URL = process.env.ROVA_AGENT_URL ?? "http://localhost:8000";

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = await req.json();

  let r: Response;
  try {
    r = await fetch(`${AGENT_URL}/api/goals/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, user_id: userId }),
    });
  } catch (err) {
    const cause = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      {
        error: "agent_unreachable",
        message: `rova-agent not reachable at ${AGENT_URL}. Start it with: cd rova-agent && uv run uvicorn rova_agent.main:app --port 8000`,
        cause,
      },
      { status: 503 },
    );
  }

  const text = await r.text();
  try {
    return NextResponse.json(JSON.parse(text), { status: r.status });
  } catch {
    return NextResponse.json(
      { error: "agent_error", status: r.status, message: text.slice(0, 500) },
      { status: r.status >= 400 ? r.status : 502 },
    );
  }
}
