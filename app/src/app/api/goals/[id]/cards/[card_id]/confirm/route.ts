import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

const AGENT_URL = process.env.ROVA_AGENT_URL ?? "http://localhost:8000";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; card_id: string }> },
) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id, card_id } = await params;
  const body = await req.json();
  const r = await fetch(
    `${AGENT_URL}/api/goals/${id}/cards/${card_id}/confirm`,
    { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body) },
  );
  return NextResponse.json(await r.json(), { status: r.status });
}
