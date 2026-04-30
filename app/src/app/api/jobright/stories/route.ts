/**
 * /api/jobright/stories
 *   GET  — vector-search STAR stories from `pattern_bank`
 *          (product='career', pattern_type='star_story').
 *   POST — add a STAR story to the pattern bank with embedding.
 *
 * Backed by Fleet CORE's pattern_bank table (migration 035) + the
 * `app/src/lib/pattern-bank` helpers (which route embeddings through the
 * LiteLLM /v1/embeddings proxy per ADR-024).
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";
import { addPattern, searchPatterns } from "@/lib/pattern-bank";
import { randomUUID } from "node:crypto";

export const runtime = "nodejs";

interface StoryBody {
  title?: string;
  situation?: string;
  task?: string;
  action?: string;
  result?: string;
  reflection?: string;
  tags?: string[];
}

export async function GET(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const query = url.searchParams.get("q") ?? "STAR story behavioural interview";
  const k = Number(url.searchParams.get("k") ?? "20");

  const sb = createServiceClient();
  const runId = randomUUID();

  let rows;
  try {
    rows = await searchPatterns(
      sb,
      { query, userId, k, product: "career" },
      { runId, userId },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "searchPatterns failed" },
      { status: 500 },
    );
  }

  const stories = rows
    .filter((r) => r.pattern_type === "star_story")
    .map((r) => {
      const b = (r.body ?? {}) as StoryBody;
      return {
        id: r.id,
        title: r.title,
        situation: b.situation ?? "",
        task: b.task ?? "",
        action: b.action ?? "",
        result: b.result ?? "",
        reflection: b.reflection ?? "",
        tags: r.tags ?? [],
        similarity: r.similarity ?? null,
        use_count: r.use_count ?? 0,
      };
    });

  return NextResponse.json({ stories });
}

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: StoryBody;
  try {
    body = (await req.json()) as StoryBody;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  if (!body.title || !body.situation || !body.action || !body.result) {
    return NextResponse.json(
      { error: "title, situation, action, result are required" },
      { status: 400 },
    );
  }

  const sb = createServiceClient();
  const runId = randomUUID();

  try {
    const row = await addPattern(
      sb,
      {
        userId,
        product: "career",
        patternType: "star_story",
        title: body.title,
        body: {
          situation: body.situation,
          task: body.task ?? "",
          action: body.action,
          result: body.result,
          reflection: body.reflection ?? "",
        },
        tags: body.tags ?? [],
      },
      { runId, userId },
    );
    return NextResponse.json({ story: row });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "addPattern failed" },
      { status: 500 },
    );
  }
}
