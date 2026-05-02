// app/src/lib/career-ops-db.ts
//
// Phase 3 Slice 2c — CareerOps data helpers.
// Mirror of audits-db.ts pattern: callers pass an authed Supabase client
// (SSR client carrying the user session). RLS on ext_career_ops.* restricts
// every query to the signed-in user automatically — no service-role client.
//
// Schema reference: products/career_ops/migrations/001_init.sql
//   ext_career_ops.runs          (user_id, resume_id, agent_run_id, goal_text, status, created_at, finished_at)
//   ext_career_ops.jobs          (run_id, source_slug, title, company, location, url, created_at)
//   ext_career_ops.matches       (run_id, job_id, score, rationale_md, created_at)
//   ext_career_ops.tailored_resumes  (match_id, resume_md, pdf_blob_path, created_at)
//   ext_career_ops.ats_scores    (match_id, score, rationale_md, created_at)
//   ext_career_ops.resumes       (user_id, pdf_blob_path, parsed_json, created_at)
//
// If backing tables are not yet migrated (dev env) all functions gracefully
// return empty arrays / zero KPIs and print a TODO comment in the error.

import type { SupabaseClient } from "@supabase/supabase-js";

// ── Type exports ─────────────────────────────────────────────────────────────

export type CareerOpsRunRow = {
  id: string;
  agent_run_id: string | null;
  goal_text: string;
  status: string;
  started_at: string | null; // alias for created_at
  finished_at: string | null;
};

export type PipelineStatus =
  | "Saved"
  | "Applied"
  | "Interviewing"
  | "Offer"
  | "Rejected";

export type MatchRow = {
  id: string;
  run_id: string;
  // from jobs (joined)
  job_id: string;
  company: string;
  title: string;
  source_slug: string;
  job_url: string;
  // match score
  match_score: number; // 0–100
  // ats score (nullable if not yet scored)
  ats_score: number | null;
  // tailored resume (nullable if not yet tailored)
  tailored_resume_md: string | null;
  tailored_pdf_path: string | null;
  tailored_version: number | null; // 1 if tailored exists, null otherwise
  // pipeline status — not yet persisted in DB; default Saved
  pipeline_status: PipelineStatus;
  // date added
  added_at: string;
};

export type CareerOpsKpis = {
  jobsSourced: number;
  avgMatch: number;
  tailoredCount: number;
  avgAts: number;
  atsAbove80: number;
};

// ── Internal helpers ──────────────────────────────────────────────────────────

function db(client: SupabaseClient) {
  // PostgREST schema header for ext_career_ops
  return client.schema("ext_career_ops");
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Returns the current user's CareerOps runs, newest first.
 * If the table doesn't exist (local env without migration applied) returns [].
 */
export async function listCareerOpsRuns(
  client: SupabaseClient,
): Promise<CareerOpsRunRow[]> {
  const { data, error } = await db(client)
    .from("runs")
    .select("id, agent_run_id, goal_text, status, created_at, finished_at")
    .order("created_at", { ascending: false });

  if (error) {
    // TODO: apply products/career_ops/migrations/001_init.sql if table missing
    console.warn("listCareerOpsRuns:", error.message);
    return [];
  }

  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    id: r.id as string,
    agent_run_id: (r.agent_run_id as string | null) ?? null,
    goal_text: (r.goal_text as string) ?? "",
    status: (r.status as string) ?? "unknown",
    started_at: (r.created_at as string | null) ?? null,
    finished_at: (r.finished_at as string | null) ?? null,
  }));
}

/**
 * Returns per-job match rows for a given run, suitable for PipelineTable.
 * Joins: matches → jobs, LEFT JOIN tailored_resumes, LEFT JOIN ats_scores.
 */
export async function listMatchesForRun(
  client: SupabaseClient,
  runId: string,
): Promise<MatchRow[]> {
  // PostgREST nested select: matches, embedded jobs, then from separate tables
  // tailored_resumes and ats_scores are 1:1 with match.id so we do two
  // parallel fetches and merge client-side (PostgREST can't cross-join them
  // cleanly without a DB view).
  const schema = db(client);

  const [matchRes, tailoredRes, atsRes] = await Promise.all([
    schema
      .from("matches")
      .select(
        "id, run_id, job_id, score, created_at, jobs(title, company, location, url, source_slug)",
      )
      .eq("run_id", runId)
      .order("score", { ascending: false }),
    schema
      .from("tailored_resumes")
      .select("id, match_id, resume_md, pdf_blob_path")
      .in(
        "match_id",
        // We'll filter post-fetch; pass a dummy .neq to avoid 400 on empty
        // "in" list — populated below after we know the match IDs.
        ["00000000-0000-0000-0000-000000000000"],
      ),
    schema
      .from("ats_scores")
      .select("id, match_id, score")
      .in("match_id", ["00000000-0000-0000-0000-000000000000"]),
  ]);

  if (matchRes.error) {
    console.warn("listMatchesForRun.matches:", matchRes.error.message);
    return [];
  }

  const matches = (matchRes.data ?? []) as Array<Record<string, unknown>>;

  if (matches.length === 0) return [];

  const matchIds = matches.map((m) => m.id as string);

  // Re-fetch tailored and ats with real match IDs
  const [tailoredFull, atsFull] = await Promise.all([
    schema
      .from("tailored_resumes")
      .select("match_id, resume_md, pdf_blob_path")
      .in("match_id", matchIds),
    schema
      .from("ats_scores")
      .select("match_id, score")
      .in("match_id", matchIds),
  ]);

  const tailoredMap = new Map<
    string,
    { resume_md: string; pdf_blob_path: string | null }
  >();
  for (const t of (tailoredFull.data ?? []) as Array<Record<string, unknown>>) {
    tailoredMap.set(t.match_id as string, {
      resume_md: t.resume_md as string,
      pdf_blob_path: (t.pdf_blob_path as string | null) ?? null,
    });
  }

  const atsMap = new Map<string, number>();
  for (const a of (atsFull.data ?? []) as Array<Record<string, unknown>>) {
    atsMap.set(a.match_id as string, a.score as number);
  }

  return matches.map((m) => {
    const job = (m.jobs as Record<string, unknown> | null) ?? {};
    const tailored = tailoredMap.get(m.id as string) ?? null;
    const ats = atsMap.get(m.id as string) ?? null;
    return {
      id: m.id as string,
      run_id: m.run_id as string,
      job_id: m.job_id as string,
      company: (job.company as string) ?? "—",
      title: (job.title as string) ?? "—",
      source_slug: (job.source_slug as string) ?? "—",
      job_url: (job.url as string) ?? "#",
      match_score: Number(m.score ?? 0),
      ats_score: ats,
      tailored_resume_md: tailored?.resume_md ?? null,
      tailored_pdf_path: tailored?.pdf_blob_path ?? null,
      tailored_version: tailored ? 1 : null,
      pipeline_status: "Saved" as PipelineStatus,
      added_at: m.created_at as string,
    };
  });
}

/**
 * Aggregates KPIs across all runs for the current user.
 * Queries are intentionally lightweight; heavy analytics deferred to a DB view.
 */
export async function aggregateCareerOpsKpis(
  client: SupabaseClient,
): Promise<CareerOpsKpis> {
  const schema = db(client);

  const [jobsRes, matchRes, tailoredRes, atsRes] = await Promise.all([
    // count of jobs this user has sourced (across all runs)
    schema.from("jobs").select("id", { count: "exact", head: true }),
    // all match scores for avg computation
    schema.from("matches").select("score"),
    // count of tailored resumes
    schema.from("tailored_resumes").select("id", { count: "exact", head: true }),
    // all ats scores for avg + above-80 computation
    schema.from("ats_scores").select("score"),
  ]);

  // Graceful degradation: any error → return zeros
  if (jobsRes.error || matchRes.error || tailoredRes.error || atsRes.error) {
    const errs = [jobsRes.error, matchRes.error, tailoredRes.error, atsRes.error]
      .filter(Boolean)
      .map((e) => e!.message);
    console.warn("aggregateCareerOpsKpis errors:", errs.join("; "));
    return { jobsSourced: 0, avgMatch: 0, tailoredCount: 0, avgAts: 0, atsAbove80: 0 };
  }

  const matchScores = ((matchRes.data ?? []) as Array<{ score: number }>).map(
    (r) => Number(r.score),
  );
  const atsScores = ((atsRes.data ?? []) as Array<{ score: number }>).map(
    (r) => Number(r.score),
  );

  const avgMatch =
    matchScores.length > 0
      ? Math.round(matchScores.reduce((a, b) => a + b, 0) / matchScores.length)
      : 0;

  const avgAts =
    atsScores.length > 0
      ? Math.round(atsScores.reduce((a, b) => a + b, 0) / atsScores.length)
      : 0;

  const atsAbove80 = atsScores.filter((s) => s >= 80).length;

  return {
    jobsSourced: jobsRes.count ?? 0,
    avgMatch,
    tailoredCount: tailoredRes.count ?? 0,
    avgAts,
    atsAbove80,
  };
}
