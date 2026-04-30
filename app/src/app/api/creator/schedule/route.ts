/**
 * POST /api/creator/schedule
 *
 * Body: { post_id: uuid, scheduled_for: ISO8601 }
 *
 * 1. Marks the creator_post as 'scheduled' with scheduled_for.
 * 2. Proxies to rova-agent /api/goals/start with goal_kind='creator_schedule_post'
 *    to enqueue a durable Inngest workflow there. (Per ADR-026 + 15-request-flows
 *    §5: Inngest is wired only inside rova-agent; the Next.js layer never calls
 *    inngest.send directly.)
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";

const AGENT_URL = process.env.ROVA_AGENT_URL ?? "http://localhost:8000";

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const postId = body.post_id;
  const scheduledFor = body.scheduled_for;
  if (!postId || !scheduledFor) {
    return NextResponse.json(
      { error: "post_id and scheduled_for are required" },
      { status: 400 },
    );
  }

  const sb = createServiceClient();
  const { data: post, error: readErr } = await sb
    .from("creator_posts")
    .select("id, platform, body, hashtags")
    .eq("id", postId)
    .eq("user_id", userId)
    .maybeSingle();
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 });
  if (!post) return NextResponse.json({ error: "post_not_found" }, { status: 404 });

  const { data: updated, error: writeErr } = await sb
    .from("creator_posts")
    .update({ status: "scheduled", scheduled_for: scheduledFor })
    .eq("id", postId)
    .eq("user_id", userId)
    .select()
    .single();
  if (writeErr) return NextResponse.json({ error: writeErr.message }, { status: 500 });

  // Kick off durable workflow on the agent side. Use the existing /api/goals/start
  // surface — that's the only goal-emission entry point that already proxies into
  // Inngest from rova-agent. The agent route owns the rova/goal.activated event.
  let agent: unknown = null;
  try {
    const r = await fetch(`${AGENT_URL}/api/goals/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: userId,
        goal_kind: "creator_schedule_post",
        goal_prompt: `Publish creator post ${postId} on ${post.platform} at ${scheduledFor}.`,
        required_values: {
          post_id: postId,
          platform: post.platform,
          body: post.body,
          hashtags: post.hashtags ?? [],
          scheduled_for: scheduledFor,
        },
      }),
    });
    const txt = await r.text();
    try {
      agent = JSON.parse(txt);
    } catch {
      agent = { raw: txt.slice(0, 500), status: r.status };
    }
  } catch (e) {
    // Loud fail per ADR-031 — surface but don't undo the DB schedule, the
    // operator can retry from the calendar surface.
    return NextResponse.json(
      {
        post: updated,
        agent_error: e instanceof Error ? e.message : String(e),
        warning: "scheduled in DB but agent enqueue failed; retry from calendar.",
      },
      { status: 207 },
    );
  }

  return NextResponse.json({ post: updated, agent });
}
