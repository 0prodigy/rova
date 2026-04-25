/**
 * POST /api/goals/start — proxy to rova-agent /api/goals/start with user_id
 * injected from Supabase session.
 */
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

const AGENT_URL = process.env.ROVA_AGENT_URL ?? "http://localhost:8000";

export async function POST(req: NextRequest) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = await req.json();
  const r = await fetch(`${AGENT_URL}/api/goals/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, user_id: user.id }),
  });
  const json = await r.json();
  return NextResponse.json(json, { status: r.status });
}
