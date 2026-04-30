/**
 * /api/jobright/score/[jobId]
 *   POST — compute (or recompute) the 10-dimension career_v1 score for a job
 *          against the user's primary resume. Persists via app/src/lib/scoring
 *          (Fleet CORE owns the rubric module).
 *
 * Pipeline:
 *   1. Resolve user, primary resume, and the jobs row.
 *   2. Ask LiteLLM (rova-classify role) for a 10-dim 0..5 raw_scores + rationales
 *      JSON, prompted verbatim with RUBRICS.career_v1 dimensions.
 *   3. computeScore + persistScoreRun → score_runs + score_dimensions.
 *   4. Mirror headline (0..100) onto match_scores so the matches feed updates.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";
import { RUBRICS, persistScoreRun } from "@/lib/scoring";
import { litellmChat } from "@/lib/litellm";
import { randomUUID } from "node:crypto";

export const runtime = "nodejs";

interface DimRaw {
  raw_score: number;
  rationale?: string;
}

type ScoreLLMResponse = Record<string, DimRaw | number>;

function parseLLMScores(text: string): {
  rawScores: Record<string, number>;
  rationales: Record<string, string>;
} {
  // Strip ```json fences if the model added them.
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  const parsed = JSON.parse(cleaned) as ScoreLLMResponse;
  const rawScores: Record<string, number> = {};
  const rationales: Record<string, string> = {};
  for (const dim of RUBRICS.career_v1.dimensions) {
    const v = parsed[dim.key];
    if (typeof v === "number") {
      rawScores[dim.key] = v;
    } else if (v && typeof v === "object" && "raw_score" in v) {
      rawScores[dim.key] = Number(v.raw_score);
      if (v.rationale) rationales[dim.key] = String(v.rationale);
    } else {
      throw new Error(`missing raw_score for dimension '${dim.key}'`);
    }
  }
  return { rawScores, rationales };
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { jobId } = await params;
  const sb = createServiceClient();

  // Resolve primary resume.
  const { data: resumeRow } = await sb
    .from("user_resumes")
    .select("id, raw_text")
    .eq("user_id", userId)
    .eq("is_primary", true)
    .limit(1)
    .maybeSingle();
  if (!resumeRow?.id) {
    return NextResponse.json(
      { error: "no primary resume — upload one on /jobright/onboarding" },
      { status: 412 },
    );
  }

  // Resolve job row.
  const { data: jobRow, error: jobErr } = await sb
    .from("jobs")
    .select("id, title, company, jd, skills, level, remote")
    .eq("id", jobId)
    .maybeSingle();
  if (jobErr || !jobRow) {
    return NextResponse.json({ error: "job not found" }, { status: 404 });
  }

  const rubric = RUBRICS.career_v1;
  const dimList = rubric.dimensions
    .map(
      (d) =>
        `- ${d.key} (weight ${d.weight}): ${d.label} — ${d.description}`,
    )
    .join("\n");
  const responseShape = rubric.dimensions
    .map((d) => `  "${d.key}": {"raw_score": <0-5 number>, "rationale": "<one sentence>"}`)
    .join(",\n");

  const systemPrompt =
    "You are a strict job-match scoring engine. Return ONLY a JSON object — no prose, no markdown fences. " +
    "Score each of the 10 career_v1 dimensions on a 0–5 integer or one-decimal scale. Be rigorous: 5 means a textbook match, 0 means absent.";

  const userPrompt = [
    "Score this job against the candidate resume on the 10-dimension career_v1 rubric.",
    "",
    "DIMENSIONS:",
    dimList,
    "",
    "JOB:",
    `Title: ${jobRow.title ?? ""}`,
    `Company: ${jobRow.company ?? ""}`,
    `Level: ${jobRow.level ?? ""}`,
    `Remote: ${jobRow.remote ?? ""}`,
    `Skills: ${Array.isArray(jobRow.skills) ? jobRow.skills.join(", ") : jobRow.skills ?? ""}`,
    "JD:",
    String(jobRow.jd ?? "").slice(0, 6000),
    "",
    "RESUME:",
    String(resumeRow.raw_text ?? "").slice(0, 6000),
    "",
    "Return JSON of the form:",
    "{",
    responseShape,
    "}",
  ].join("\n");

  const runId = randomUUID();
  let llmText: string;
  try {
    llmText = await litellmChat({
      runId,
      userId,
      role: "rova-classify",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      maxTokens: 1500,
      temperature: 0.1,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "LLM scoring failed" },
      { status: 502 },
    );
  }

  let rawScores: Record<string, number>;
  let rationales: Record<string, string>;
  try {
    ({ rawScores, rationales } = parseLLMScores(llmText));
  } catch (e) {
    return NextResponse.json(
      {
        error: `scoring_parse_failed: ${e instanceof Error ? e.message : "unknown"}`,
        raw: llmText.slice(0, 500),
      },
      { status: 502 },
    );
  }

  let persisted;
  try {
    persisted = await persistScoreRun(sb, {
      userId,
      product: "career",
      subjectType: "job",
      subjectId: jobRow.id,
      rubric,
      rawScores,
      rationales,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "persist failed" },
      { status: 500 },
    );
  }

  // Mirror the headline score onto match_scores so the matches feed updates.
  const score100 = Math.max(0, Math.min(100, persisted.overall * 20)); // 0-5 → 0-100
  await sb.from("match_scores").upsert(
    {
      user_id: userId,
      resume_id: resumeRow.id,
      job_id: jobRow.id,
      score: score100,
      score_run_id: persisted.scoreRunId,
      computed_at: new Date().toISOString(),
    },
    { onConflict: "user_id,resume_id,job_id" },
  );

  // Fetch the just-persisted dimensions for the UI to render.
  const { data: dims } = await sb
    .from("score_dimensions")
    .select("dimension, weight, raw_score, weighted_score, rationale")
    .eq("score_run_id", persisted.scoreRunId)
    .order("weighted_score", { ascending: false });
  const dimensions = (dims ?? []).map((d) => ({
    dimension: d.dimension as string,
    weight: Number(d.weight),
    raw_score: Number(d.raw_score),
    weighted_score: Number(d.weighted_score),
    rationale: (d.rationale as string | null) ?? null,
  }));

  return NextResponse.json({
    score_run_id: persisted.scoreRunId,
    overall_score: persisted.overall,
    grade: persisted.grade,
    score: score100,
    dimensions,
  });
}
