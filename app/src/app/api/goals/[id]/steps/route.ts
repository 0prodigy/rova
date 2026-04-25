import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";

const AGENT_URL = process.env.ROVA_AGENT_URL ?? "http://localhost:8000";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  const r = await fetch(`${AGENT_URL}/api/goals/${id}/steps`);
  return NextResponse.json(await r.json(), { status: r.status });
}
