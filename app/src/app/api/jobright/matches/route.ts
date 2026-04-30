/**
 * /api/jobright/matches
 *   GET — query Supabase for the current user's job matches with optional
 *         filters in the querystring. Joins `jobs` × `match_scores` against
 *         the user's primary resume.
 *
 * If the matcher pipeline hasn't populated those tables yet (or the tables
 * don't exist in this environment), the endpoint returns an empty result set
 * — no synthetic-mock fallback. Querystring contract is preserved:
 *   remote, level, visa, employer, min_salary, within_days, cursor, page_size.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";
import type { JobMatch } from "@/lib/jobright-mock";

export const runtime = "nodejs";

const EMPTY_RESPONSE = { matches: [] as JobMatch[], next_cursor: null, total: 0 };

export async function GET(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { searchParams } = req.nextUrl;
  const remote = searchParams.get("remote");
  const level = searchParams.get("level");
  const visa = searchParams.get("visa");
  const employer = searchParams.get("employer");
  const minSalary = Number(searchParams.get("min_salary") ?? 0);
  const within = Number(searchParams.get("within_days") ?? 365);
  const cursor = Number(searchParams.get("cursor") ?? 0);
  const pageSize = Number(searchParams.get("page_size") ?? 25);

  const sb = createServiceClient();

  // Resolve the user's primary resume so we know which match_scores set to
  // pull. If they have no resume yet, there can't be matches.
  const { data: resumeRow } = await sb
    .from("user_resumes")
    .select("id")
    .eq("user_id", userId)
    .eq("is_primary", true)
    .limit(1)
    .maybeSingle();

  if (!resumeRow?.id) {
    return NextResponse.json(EMPTY_RESPONSE);
  }

  // Build the jobs × match_scores query. The matcher pipeline (P5) populates
  // these tables; until then this query returns nothing and we surface an
  // empty result rather than fabricated data.
  let query = sb
    .from("match_scores")
    .select(
      "score, job:jobs!inner(id, title, company, location, remote, level, salary_min, salary_max, posted_at, visa, employer_tier, jd, tags, skills)",
      { count: "exact" },
    )
    .eq("resume_id", resumeRow.id)
    .order("score", { ascending: false });

  if (remote && remote !== "any") query = query.eq("job.remote", remote);
  if (level && level !== "any") query = query.eq("job.level", level);
  if (visa === "yes") query = query.eq("job.visa", true);
  if (visa === "no") query = query.eq("job.visa", false);
  if (employer && employer !== "any") query = query.eq("job.employer_tier", employer);
  if (minSalary > 0) query = query.gte("job.salary_min", minSalary);
  if (within > 0) {
    const since = new Date(Date.now() - within * 24 * 3600 * 1000).toISOString();
    query = query.gte("job.posted_at", since);
  }

  query = query.range(cursor, cursor + pageSize - 1);

  const { data, error, count } = await query;

  if (error) {
    // Tables not present (relation does not exist) or other schema mismatch —
    // fall back to honest empty result.
    return NextResponse.json(EMPTY_RESPONSE);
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

  const rows = (data ?? []) as unknown as Row[];

  const matches: JobMatch[] = rows
    .filter((r) => r.job)
    .map((r) => {
      const postedDays = r.job.posted_at
        ? Math.max(
            0,
            Math.floor(
              (Date.now() - new Date(r.job.posted_at).getTime()) /
                (24 * 3600 * 1000),
            ),
          )
        : 0;
      return {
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
    });

  const total = count ?? matches.length;
  const nextCursor = cursor + pageSize < total ? cursor + pageSize : null;

  return NextResponse.json({
    matches,
    next_cursor: nextCursor,
    total,
  });
}
