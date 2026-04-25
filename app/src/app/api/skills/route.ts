import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";

const AGENT_URL = process.env.ROVA_AGENT_URL ?? "http://localhost:8000";

export async function GET(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const r = await fetch(
    `${AGENT_URL}/api/skills?user_id=${encodeURIComponent(userId)}`,
  );
  return NextResponse.json(await r.json(), { status: r.status });
}
