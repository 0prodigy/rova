/**
 * /api/jobright/matches/[id] — single match detail (mock).
 */
import { NextRequest, NextResponse } from "next/server";
import { mockMatches } from "@/lib/jobright-mock";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const baseId = id.replace(/_p\d+$/, "");
  const match = mockMatches().find((m) => m.id === baseId);
  if (!match) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ match: { ...match, id } });
}
