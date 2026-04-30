/**
 * POST /api/jobright/match
 *
 * Synchronously scores the authenticated user's primary resume against the
 * 100 most-recent `jobs` rows. For each (resume, job) pair:
 *
 *   1. Calls LiteLLM (rova-classify) with a JSON-only prompt asking for the
 *      10-dim `career_v1` rubric breakdown.
 *   2. computeScore() → grade + overall (0..5).
 *   3. persistScoreRun() → score_runs + score_dimensions row set.
 *   4. UPSERT match_scores with score = overall * 20 (0..100 mapping).
 *
 * Concurrency capped at 5 in-flight LLM calls to respect LiteLLM proxy limits.
 * Per-job failures are collected and returned; one bad LLM response should
 * not kill the whole batch.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";
import { litellmChat } from "@/lib/litellm";
import { RUBRICS, persistScoreRun, type ScoringDimension } from "@/lib/scoring";
import type { SupabaseClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const maxDuration = 300;

interface JobLite {
  id: string;
  title: string;
  company: string;
  location: string | null;
  jd: string | null;
}

interface ResumeLite {
  id: string;
  raw_text: string | null;
  name: string;
}

interface MatchError {
  job_id: string;
  message: string;
}

const RUBRIC = RUBRICS.career_v1;
const LLM_CONCURRENCY = 5;
/** Jobs scored inline (sync path). Above this threshold we fire Inngest. */
const SYNC_THRESHOLD = 50;
const JOB_LIMIT = 50; // sync path cap — also the Inngest batch size
const JD_TRUNCATE = 4000;
const RESUME_TRUNCATE = 4000;

// ── Prompt ───────────────────────────────────────────────────────────────────

function buildPrompt(resume: ResumeLite, job: JobLite): string {
  const dimsList = RUBRIC.dimensions
    .map(
      (d: ScoringDimension) =>
        `  - ${d.key}: ${d.label}. ${d.description}`,
    )
    .join("\n");

  const resumeText = (resume.raw_text ?? "").slice(0, RESUME_TRUNCATE);
  const jdText = (job.jd ?? "").slice(0, JD_TRUNCATE);

  return [
    "You are a career-fit scorer. Given a candidate resume and a job description,",
    "produce a JSON object scoring each of the 10 dimensions on a 0-5 scale where",
    "0=no signal, 2.5=neutral, 5=ideal. Provide a one-sentence rationale per dim.",
    "",
    "Dimensions:",
    dimsList,
    "",
    "Return STRICT JSON, no prose, no markdown fences:",
    '{ "<dim_key>": { "score": <0..5>, "rationale": "<short>" }, ... }',
    "",
    "RESUME:",
    resumeText || "(empty)",
    "",
    `JOB: ${job.title} @ ${job.company}${job.location ? ` (${job.location})` : ""}`,
    "JD:",
    jdText || "(empty)",
  ].join("\n");
}

// ── LLM JSON parsing (strip code fences, fallback on parse fail) ─────────────

interface DimResponse {
  score: number;
  rationale?: string;
}

function extractJson(raw: string): Record<string, DimResponse> | null {
  let text = raw.trim();
  // Strip ```json ... ``` or ``` ... ``` wrappers.
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) text = fenceMatch[1].trim();
  // Find first { ... last }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function fallbackScores(): {
  scores: Record<string, number>;
  rationales: Record<string, string>;
} {
  const scores: Record<string, number> = {};
  const rationales: Record<string, string> = {};
  for (const d of RUBRIC.dimensions) {
    scores[d.key] = 2.5;
    rationales[d.key] = "LLM response unparseable; default neutral score applied.";
  }
  return { scores, rationales };
}

function coerceScores(
  parsed: Record<string, DimResponse>,
): {
  scores: Record<string, number>;
  rationales: Record<string, string>;
} {
  const scores: Record<string, number> = {};
  const rationales: Record<string, string> = {};
  for (const d of RUBRIC.dimensions) {
    const entry = parsed[d.key];
    let s = typeof entry?.score === "number" ? entry.score : NaN;
    if (!Number.isFinite(s)) s = 2.5;
    if (s < 0) s = 0;
    if (s > 5) s = 5;
    scores[d.key] = s;
    rationales[d.key] = entry?.rationale ?? "";
  }
  return { scores, rationales };
}

// ── Concurrency limiter ──────────────────────────────────────────────────────

class Sem {
  private free: number;
  private waiters: Array<() => void> = [];
  constructor(n: number) {
    this.free = n;
  }
  async acquire(): Promise<void> {
    if (this.free > 0) {
      this.free--;
      return;
    }
    return new Promise((r) => this.waiters.push(r));
  }
  release(): void {
    const next = this.waiters.shift();
    if (next) next();
    else this.free++;
  }
}

// ── Per-job pipeline ─────────────────────────────────────────────────────────

async function scoreOne(
  sb: SupabaseClient,
  userId: string,
  resume: ResumeLite,
  job: JobLite,
): Promise<void> {
  const runId = crypto.randomUUID(); // tracing ID for litellm; fresh per call

  const reply = await litellmChat({
    runId,
    userId,
    role: "rova-classify",
    messages: [
      {
        role: "system",
        content: "You output strict JSON for a 10-dimension career fit rubric.",
      },
      { role: "user", content: buildPrompt(resume, job) },
    ],
    maxTokens: 1024,
    temperature: 0.2,
  });

  const parsed = extractJson(reply);
  const { scores, rationales } = parsed
    ? coerceScores(parsed)
    : fallbackScores();

  const persisted = await persistScoreRun(sb, {
    userId,
    product: "career",
    subjectType: "job",
    subjectId: job.id,
    rubric: RUBRIC,
    rawScores: scores,
    rationales,
  });

  // Map 0..5 → 0..100 to match match_scores.score CHECK (0..100).
  const mapped = Math.round(persisted.overall * 20 * 100) / 100;

  const { error: upErr } = await sb
    .from("match_scores")
    .upsert(
      {
        user_id: userId,
        resume_id: resume.id,
        job_id: job.id,
        score: mapped,
        score_run_id: persisted.scoreRunId,
        computed_at: new Date().toISOString(),
      },
      { onConflict: "user_id,resume_id,job_id" },
    );
  if (upErr) {
    throw new Error(`match_scores upsert: ${upErr.message}`);
  }
}

// ── Route ────────────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const sb = createServiceClient();

  // Resolve primary resume (or most recent if none flagged primary).
  const { data: resumeRows, error: resumeErr } = await sb
    .from("user_resumes")
    .select("id, raw_text, name, is_primary, created_at")
    .eq("user_id", userId)
    .order("is_primary", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1);
  if (resumeErr) {
    return NextResponse.json({ error: resumeErr.message }, { status: 500 });
  }
  const resume = (resumeRows?.[0] ?? null) as ResumeLite | null;
  if (!resume) {
    return NextResponse.json(
      { error: "no resume on file — upload one before running match" },
      { status: 400 },
    );
  }

  // Count unscored jobs for this resume to decide sync vs async path.
  const { count: unscoredCount, error: countErr } = await sb
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .not(
      "id",
      "in",
      `(SELECT job_id FROM match_scores WHERE resume_id = '${resume.id}')`,
    );
  if (countErr) {
    return NextResponse.json({ error: countErr.message }, { status: 500 });
  }
  const totalUnscored = unscoredCount ?? 0;

  if (totalUnscored === 0) {
    // Check whether there are any jobs at all.
    const { count: jobCount } = await sb
      .from("jobs")
      .select("id", { count: "exact", head: true });
    if (!jobCount) {
      return NextResponse.json({
        scored: 0,
        errors: [],
        hint: "No jobs in DB — run /api/jobs/ingest first.",
      });
    }
    return NextResponse.json({
      scored: 0,
      total: 0,
      resume_id: resume.id,
      errors: [],
      hint: "All jobs already scored for this resume.",
    });
  }

  // ── Async path: fire Inngest and return 202 ──────────────────────────────
  if (totalUnscored > SYNC_THRESHOLD) {
    // Create an agent_runs tracking row so the run-detail UI can render progress.
    const runId = crypto.randomUUID();
    const { error: runErr } = await sb.from("agent_runs").insert({
      id: runId,
      user_id: userId,
      goal_type: "user_defined",
      goal: "match_scoring",
      status: "running",
      current_node: "match_scoring",
      current_thought: `Scoring ${totalUnscored} jobs in batches of 50…`,
      params: { resume_id: resume.id, total_jobs: totalUnscored, batch_size: 50 },
    });
    if (runErr) {
      return NextResponse.json({ error: runErr.message }, { status: 500 });
    }

    // Fire the Inngest event.
    const inngestEventKey = process.env.INNGEST_EVENT_KEY;
    if (!inngestEventKey) {
      console.warn("[match] INNGEST_EVENT_KEY not set; match_scoring event not fired");
    } else {
      const inngestUrl = process.env.INNGEST_BASE_URL ?? "https://inn.gs/e";
      const payload = {
        name: "rova/career.match_scoring",
        id: `${runId}:match_scoring:${Date.now()}`,
        data: {
          run_id: runId,
          user_id: userId,
          resume_id: resume.id,
        },
      };
      try {
        const resp = await fetch(`${inngestUrl}/${inngestEventKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!resp.ok) {
          console.error("[match] Inngest dispatch failed:", await resp.text());
        }
      } catch (e) {
        console.error("[match] Inngest dispatch error:", e);
      }
    }

    return NextResponse.json(
      {
        async: true,
        run_id: runId,
        total_unscored: totalUnscored,
        resume_id: resume.id,
        message: `Scoring ${totalUnscored} jobs in background — watch progress at /runs/${runId}`,
      },
      { status: 202 },
    );
  }

  // ── Sync path: score inline (≤50 jobs) ──────────────────────────────────

  // Pull unscored jobs only (up to SYNC_THRESHOLD).
  const { data: jobRows, error: jobErr } = await sb
    .rpc("get_unscored_jobs", { p_resume_id: resume.id, p_limit: JOB_LIMIT })
    .select();
  // Fall back to plain select if the RPC doesn't exist yet.
  const useFallback = jobErr != null;
  let jobs: JobLite[] = [];
  if (useFallback) {
    const { data: fallbackRows, error: fallbackErr } = await sb
      .from("jobs")
      .select("id, title, company, location, jd")
      .order("posted_at", { ascending: false, nullsFirst: false })
      .limit(JOB_LIMIT);
    if (fallbackErr) {
      return NextResponse.json({ error: fallbackErr.message }, { status: 500 });
    }
    jobs = (fallbackRows ?? []) as JobLite[];
  } else {
    jobs = (jobRows ?? []) as JobLite[];
  }

  if (jobs.length === 0) {
    return NextResponse.json({
      scored: 0,
      errors: [],
      hint: "No jobs in DB — run /api/jobs/ingest first.",
    });
  }

  const sem = new Sem(LLM_CONCURRENCY);
  const errors: MatchError[] = [];
  let scored = 0;

  await Promise.all(
    jobs.map(async (job) => {
      await sem.acquire();
      try {
        await scoreOne(sb, userId, resume, job);
        scored++;
      } catch (e) {
        errors.push({
          job_id: job.id,
          message: e instanceof Error ? e.message : String(e),
        });
      } finally {
        sem.release();
      }
    }),
  );

  return NextResponse.json({
    scored,
    total: jobs.length,
    resume_id: resume.id,
    errors,
  });
}
