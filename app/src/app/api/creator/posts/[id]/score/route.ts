/**
 * POST /api/creator/posts/[id]/score
 *
 * Run the creator_v1 10-dim rubric on a draft. Calls LiteLLM via the gateway
 * (rova-classify) to get per-dimension raw scores in [0,5], then persists via
 * the Fleet CORE scoring helper. Idempotent on the (user, product, subject,
 * rubric_version) unique constraint.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";
import { litellmChat } from "@/lib/litellm";
import { RUBRICS, persistScoreRun } from "@/lib/scoring";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

interface DimScore {
  raw: number;
  rationale?: string;
}

function dimensionsPrompt(): string {
  const lines = RUBRICS.creator_v1.dimensions.map(
    (d) => `  - ${d.key}: ${d.label} — ${d.description}`,
  );
  return lines.join("\n");
}

function parseDimScores(content: string): Record<string, DimScore> {
  let raw = content.trim();
  const fenced = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  if (fenced) raw = fenced[1];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const first = raw.indexOf("{");
    const last = raw.lastIndexOf("}");
    if (first === -1 || last <= first) throw new Error("LLM did not return JSON");
    parsed = JSON.parse(raw.slice(first, last + 1));
  }
  const out: Record<string, DimScore> = {};
  if (typeof parsed !== "object" || parsed === null) throw new Error("non-object JSON");
  const obj = parsed as Record<string, unknown>;
  for (const dim of RUBRICS.creator_v1.dimensions) {
    const v = obj[dim.key];
    let rawScore = 2.5;
    let rationale: string | undefined;
    if (typeof v === "number") rawScore = v;
    else if (typeof v === "object" && v !== null) {
      const vv = v as Record<string, unknown>;
      if (typeof vv.score === "number") rawScore = vv.score;
      else if (typeof vv.raw === "number") rawScore = vv.raw;
      if (typeof vv.rationale === "string") rationale = vv.rationale;
    }
    rawScore = Math.max(0, Math.min(5, rawScore));
    out[dim.key] = { raw: rawScore, rationale };
  }
  return out;
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  const sb = createServiceClient();
  const { data: post, error: readErr } = await sb
    .from("creator_posts")
    .select("id, user_id, platform, body, hashtags, voice_profile_id")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 });
  if (!post) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const sysPrompt =
    "You score a social-media post draft on 10 dimensions of the creator_v1 rubric. " +
    "Return ONLY a single JSON object whose keys are dimension keys, each mapping to " +
    `{"score": float in [0,5], "rationale": string ≤120 chars}. Dimensions:\n${dimensionsPrompt()}`;

  const userPrompt =
    `PLATFORM: ${post.platform}\n` +
    `BODY:\n${post.body}\n` +
    `HASHTAGS: ${(post.hashtags ?? []).join(" ")}\n` +
    "Score now.";

  let content: string;
  try {
    content = await litellmChat({
      runId: id,
      userId,
      role: "rova-classify",
      messages: [
        { role: "system", content: sysPrompt },
        { role: "user", content: userPrompt },
      ],
      maxTokens: 900,
      temperature: 0.0,
    });
  } catch (e) {
    return NextResponse.json(
      { error: "llm_failed", detail: e instanceof Error ? e.message : String(e) },
      { status: 502 },
    );
  }

  let dims: Record<string, DimScore>;
  try {
    dims = parseDimScores(content);
  } catch (e) {
    return NextResponse.json(
      {
        error: "score_parse_failed",
        detail: e instanceof Error ? e.message : String(e),
        raw: content.slice(0, 500),
      },
      { status: 502 },
    );
  }

  const rawScores: Record<string, number> = {};
  const rationales: Record<string, string> = {};
  for (const [k, v] of Object.entries(dims)) {
    rawScores[k] = v.raw;
    if (v.rationale) rationales[k] = v.rationale;
  }

  let result;
  try {
    result = await persistScoreRun(sb, {
      userId,
      product: "creator",
      subjectType: "post",
      subjectId: id,
      rubric: RUBRICS.creator_v1,
      rawScores,
      rationales,
    });
  } catch (e) {
    return NextResponse.json(
      { error: "persist_failed", detail: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }

  return NextResponse.json({
    score_run_id: result.scoreRunId,
    overall: result.overall,
    grade: result.grade,
    dimensions: rawScores,
    rationales,
  });
}
