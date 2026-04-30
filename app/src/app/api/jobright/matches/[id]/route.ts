/**
 * /api/jobright/matches/[id] — single match detail.
 *
 * Reads from the real `jobs` × `match_scores` tables. Returns 404 when the
 * row does not exist (or the tables are not yet present in this environment).
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";
import type { JobMatch } from "@/lib/jobright-mock";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await params;
  const sb = createServiceClient();

  const { data: resumeRow } = await sb
    .from("user_resumes")
    .select("id")
    .eq("user_id", userId)
    .eq("is_primary", true)
    .limit(1)
    .maybeSingle();

  if (!resumeRow?.id) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const { data, error } = await sb
    .from("match_scores")
    .select(
      "score, job:jobs!inner(id, title, company, location, remote, level, salary_min, salary_max, posted_at, visa, employer_tier, jd, tags, skills)",
    )
    .eq("resume_id", resumeRow.id)
    .eq("job_id", id)
    .limit(1)
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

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

  const r = data as unknown as Row;
  const postedDays = r.job.posted_at
    ? Math.max(
        0,
        Math.floor(
          (Date.now() - new Date(r.job.posted_at).getTime()) /
            (24 * 3600 * 1000),
        ),
      )
    : 0;

  const match: JobMatch = {
    id: r.job.id,
    title: r.job.title,
    company: r.job.company,
    location: r.job.location ?? "",
    remote: r.job.remote,
    level: r.job.level,
    salary_min: r.job.salary_min ?? 0,
    salary_max: r.job.salary_max ?? 0,
    posted_days_ago: postedDays,
    visa: !!r.job.visa,
    employer_tier: r.job.employer_tier,
    match_score: Math.round(r.score),
    tags: r.job.tags ?? [],
    jd: r.job.jd ?? "",
    skills: r.job.skills ?? [],
  };

  // 10-dimension breakdown (Fleet CORE migration 034). Latest score_run for
  // (user, product='career', subject_type='job', subject_id=jobId).
  let dimensions:
    | {
        dimension: string;
        weight: number;
        raw_score: number;
        weighted_score: number;
        rationale: string | null;
      }[]
    | null = null;

  const { data: scoreRun } = await sb
    .from("score_runs")
    .select("id")
    .eq("user_id", userId)
    .eq("product", "career")
    .eq("subject_type", "job")
    .eq("subject_id", id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (scoreRun?.id) {
    const { data: dims } = await sb
      .from("score_dimensions")
      .select("dimension, weight, raw_score, weighted_score, rationale")
      .eq("score_run_id", scoreRun.id)
      .order("weighted_score", { ascending: false });
    if (dims && dims.length > 0) {
      dimensions = dims.map((d) => ({
        dimension: d.dimension as string,
        weight: Number(d.weight),
        raw_score: Number(d.raw_score),
        weighted_score: Number(d.weighted_score),
        rationale: (d.rationale as string | null) ?? null,
      }));
    }
  }

  return NextResponse.json({ match, dimensions });
}
