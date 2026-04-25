/**
 * /api/jobright/digest
 *   GET — returns "today's top matches" + "follow-ups due today" + "upcoming
 *         interviews this week". Uses application_tracker as the source of
 *         truth; matches are mocked since the matcher pipeline ships in P5.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";
import { mockMatches } from "@/lib/jobright-mock";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const sb = createServiceClient();

  const now = new Date();
  const weekFromNow = new Date(now.getTime() + 7 * 24 * 3600 * 1000);

  const [followups, interviews] = await Promise.all([
    sb.from("application_tracker")
      .select("id, job_title, company, status, next_action_due_at")
      .eq("user_id", userId)
      .lte("next_action_due_at", new Date(now.getTime() + 24 * 3600 * 1000).toISOString())
      .neq("status", "rejected")
      .neq("status", "withdrawn"),
    sb.from("application_tracker")
      .select("id, job_title, company, status, next_action_due_at")
      .eq("user_id", userId)
      .eq("status", "interview")
      .lte("next_action_due_at", weekFromNow.toISOString()),
  ]);

  return NextResponse.json({
    top_matches: mockMatches().slice(0, 5),
    followups_due_today: followups.data ?? [],
    interviews_this_week: interviews.data ?? [],
  });
}
