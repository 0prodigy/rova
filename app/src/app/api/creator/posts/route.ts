/**
 * /api/creator/posts
 *   GET  — list current user's posts (optional ?status=, ?platform=)
 *   POST — create a draft (or multiple, one per platform)
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const platform = url.searchParams.get("platform");

  const sb = createServiceClient();
  let q = sb.from("creator_posts").select("*").eq("user_id", userId);
  if (status) q = q.eq("status", status);
  if (platform) q = q.eq("platform", platform);
  const { data, error } = await q.order("updated_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ posts: data ?? [] });
}

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));

  // Accept either a single post or an array of platform-specific drafts.
  const drafts = Array.isArray(body.drafts) ? body.drafts : [body];
  const rows = drafts
    .filter((d: { platform?: string; body?: string }) => d.platform && d.body)
    .map((d: {
      platform: string;
      body: string;
      hashtags?: string[];
      voice_profile_id?: string;
      media_assets?: unknown[];
      copy_payload?: unknown;
      source_run_id?: string;
    }) => ({
      user_id: userId,
      voice_profile_id: d.voice_profile_id ?? null,
      platform: d.platform,
      body: d.body,
      hashtags: d.hashtags ?? [],
      media_assets: d.media_assets ?? [],
      status: "draft" as const,
      copy_payload: d.copy_payload ?? null,
      source_run_id: d.source_run_id ?? null,
    }));

  if (rows.length === 0) {
    return NextResponse.json({ error: "no valid drafts" }, { status: 400 });
  }

  const sb = createServiceClient();
  const { data, error } = await sb.from("creator_posts").insert(rows).select();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ posts: data ?? [] });
}
