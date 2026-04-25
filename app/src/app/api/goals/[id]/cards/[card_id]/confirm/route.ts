import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";

const AGENT_URL = process.env.ROVA_AGENT_URL ?? "http://localhost:8000";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; card_id: string }> },
) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id, card_id } = await params;
  const body = await req.json();
  const r = await fetch(
    `${AGENT_URL}/api/goals/${id}/cards/${card_id}/confirm`,
    { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body) },
  );
  return NextResponse.json(await r.json(), { status: r.status });
}
