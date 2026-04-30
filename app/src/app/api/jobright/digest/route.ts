/**
 * /api/jobright/digest
 *   GET — returns "today's top matches" + "follow-ups due today" + "upcoming
 *         interviews this week". Uses application_tracker as the source of
 *         truth. Top matches are pulled from the matcher pipeline output;
 *         when that pipeline hasn't populated the tables yet, top_matches is
 *         an empty array (no synthetic-mock fallback).
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";
import type { JobMatch } from "@/lib/jobright-mock";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const sb = createServiceClient();

  const now = new Date();
  const weekFromNow = new Date(now.getTime() + 7 * 24 * 3600 * 1000);

  // Resolve primary resume so we can pull top matches against it. Absent that,
  // top_matches is empty.
  const { data: resumeRow } = await sb
    .from("user_resumes")
    .select("id")
    .eq("user_id", userId)
    .eq("is_primary", true)
    .limit(1)
    .maybeSingle();

  const topMatchesPromise: Promise<JobMatch[]> = (async () => {
    if (!resumeRow?.id) return [];
    const { data, error } = await sb
      .from("match_scores")
      .select(
        "score, job:jobs!inner(id, title, company, location, remote, level, salary_min, salary_max, posted_at, visa, employer_tier, jd, tags, skills)",
      )
      .eq("resume_id", resumeRow.id)
      .order("score", { ascending: false })
      .limit(5);
    if (error || !data) return [];
    type Row = {
      score: number;
      job: {
        id: string;
        title: string;
        company: string;
        location: string | null;
        remote: JobMatch["remote"];
        level: JobMatch["level"];
        salary_min: number | null;
        salary_max: number | null;
        posted_at: string | null;
        visa: boolean | null;
        employer_tier: JobMatch["employer_tier"];
        jd: string | null;
        tags: string[] | null;
        skills: { name: string; have: boolean }[] | null;
      };
    };
    return (data as unknown as Row[])
      .filter((r) => r.job)
      .map((r) => ({
        id: r.job.id,
        title: r.job.title,
        company: r.job.company,
        location: r.job.location ?? "",
        remote: r.job.remote,
        level: r.job.level,
        salary_min: r.job.salary_min ?? 0,
        salary_max: r.job.salary_max ?? 0,
        posted_days_ago: r.job.posted_at
          ? Math.max(
              0,
              Math.floor(
                (Date.now() - new Date(r.job.posted_at).getTime()) /
                  (24 * 3600 * 1000),
              ),
            )
          : 0,
        visa: !!r.job.visa,
        employer_tier: r.job.employer_tier,
        match_score: Math.round(r.score),
        tags: r.job.tags ?? [],
        jd: r.job.jd ?? "",
        skills: r.job.skills ?? [],
      }));
  })();

  const [topMatches, followups, interviews] = await Promise.all([
    topMatchesPromise,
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
    top_matches: topMatches,
    followups_due_today: followups.data ?? [],
    interviews_this_week: interviews.data ?? [],
  });
}
