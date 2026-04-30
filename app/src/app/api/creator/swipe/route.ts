/**
 * /api/creator/swipe
 *   GET  ?q=... — pgvector recall over pattern_bank (pattern_type='swipe_post',
 *                 product='creator') via Fleet CORE searchPatterns.
 *                 Without ?q, returns the user's recent swipe-file rows.
 *   POST       — addPattern: ingest a swipe-file entry from {title, body, source_url, tags}
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";
import { addPattern, searchPatterns } from "@/lib/pattern-bank";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim();
  const sb = createServiceClient();

  if (q) {
    try {
      const matches = await searchPatterns(
        sb,
        { query: q, userId, product: "creator", k: 12 },
        { runId: "creator-swipe-search", userId },
      );
      // Filter to swipe_post only — searchPatterns scopes by product but not type.
      const filtered = matches.filter((m) => m.pattern_type === "swipe_post");
      return NextResponse.json({ matches: filtered });
    } catch (e) {
      return NextResponse.json(
        { error: "search_failed", detail: e instanceof Error ? e.message : String(e) },
        { status: 502 },
      );
    }
  }

  const { data, error } = await sb
    .from("pattern_bank")
    .select("id, title, body, tags, use_count, last_used_at, created_at, source_url")
    .eq("user_id", userId)
    .eq("product", "creator")
    .eq("pattern_type", "swipe_post")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ matches: data ?? [] });
}

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (!body.title || !body.body) {
    return NextResponse.json({ error: "title and body are required" }, { status: 400 });
  }
  const sb = createServiceClient();
  try {
    const row = await addPattern(
      sb,
      {
        userId,
        product: "creator",
        patternType: "swipe_post",
        title: String(body.title),
        body: typeof body.body === "string" ? { text: body.body } : body.body,
        tags: Array.isArray(body.tags) ? body.tags : [],
        sourceUrl: body.source_url ?? null,
        embedText:
          typeof body.body === "string"
            ? `${body.title}\n${body.body}`
            : `${body.title}\n${JSON.stringify(body.body)}`,
      },
      { runId: "creator-swipe-add", userId },
    );
    return NextResponse.json({ pattern: row });
  } catch (e) {
    return NextResponse.json(
      { error: "ingest_failed", detail: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
