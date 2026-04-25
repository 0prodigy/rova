/**
 * /api/jobright/salary?role=Senior&location=SF — returns mock comp data.
 */
import { NextRequest, NextResponse } from "next/server";
import { mockSalary } from "@/lib/jobright-mock";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const role = req.nextUrl.searchParams.get("role") ?? "Senior Software Engineer";
  const location = req.nextUrl.searchParams.get("location") ?? "Remote (US)";
  return NextResponse.json({ rows: mockSalary(role, location) });
}
