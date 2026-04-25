/**
 * /api/jobright/matches
 *   GET — returns mock matches with optional filters in querystring.
 *
 * Real backend integration is a P5 ticket; until then the mock data covers
 * the UI surface.
 */
import { NextRequest, NextResponse } from "next/server";
import { mockMatches } from "@/lib/jobright-mock";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const remote = searchParams.get("remote");
  const level = searchParams.get("level");
  const visa = searchParams.get("visa");
  const employer = searchParams.get("employer");
  const minSalary = Number(searchParams.get("min_salary") ?? 0);
  const within = Number(searchParams.get("within_days") ?? 365);
  const cursor = Number(searchParams.get("cursor") ?? 0);
  const pageSize = Number(searchParams.get("page_size") ?? 25);

  const all = [];
  // multiply mock data so infinite scroll has something to show
  for (let i = 0; i < 10; i++) {
    for (const m of mockMatches()) {
      all.push({ ...m, id: `${m.id}_p${i}` });
    }
  }
  const filtered = all.filter((m) => {
    if (remote && remote !== "any" && m.remote !== remote) return false;
    if (level && level !== "any" && m.level !== level) return false;
    if (visa === "yes" && !m.visa) return false;
    if (visa === "no" && m.visa) return false;
    if (employer && employer !== "any" && m.employer_tier !== employer) return false;
    if (m.salary_min < minSalary) return false;
    if (m.posted_days_ago > within) return false;
    return true;
  });
  const slice = filtered.slice(cursor, cursor + pageSize);
  const nextCursor = cursor + pageSize < filtered.length ? cursor + pageSize : null;

  return NextResponse.json({
    matches: slice,
    next_cursor: nextCursor,
    total: filtered.length,
  });
}
