// Phase 2 Slice 2e / commit 3 — POST /api/chat/[thread_id]/message
//
// Auth-gated message-post endpoint backing the chat rail at
// /g/[goal_id]. Inserts the user's message into `public.chat_message`,
// then immediately inserts a stubbed agent acknowledgement so the rail
// shows feedback without waiting on a runtime that doesn't exist yet
// (the actual run dispatch + ui_* emissions land in Slice 2f when the
// CareerOps skill is refactored onto the engine primitive).
//
// Auth flow:
//   1. SSR client reads the user's session JWT from cookies.
//   2. Anonymous request -> 401.
//   3. Insert with `user_id`-implicit RLS (the policy on chat_message
//      walks chat_thread.user_id = auth.uid()) — a request scoped to a
//      thread the caller doesn't own simply finds 0 rows on the thread
//      lookup and 404s here, never bleeding into another tenant.
//
// Response shape: { user_message, agent_message } where both are
// freshly-inserted ChatMessageRow objects. The chat rail uses these to
// reconcile its optimistic-rendered tmp row + paint the agent ack.
//
// No service-role keys touched — everything goes through the user's
// session JWT and RLS. Same posture as the rest of the app's API
// routes.

import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ thread_id: string }> };

type ChatMessageRow = {
  id: string;
  thread_id: string;
  role: "user" | "agent" | "system" | "tool";
  content: string | null;
  tool_call: Record<string, unknown> | null;
  surface_event_id: string | null;
  run_id: string | null;
  created_at: string;
};

type ThreadRow = {
  id: string;
  user_id: string;
  goal_id: string;
};

const MAX_LEN = 8000;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest, ctx: Params) {
  const { thread_id } = await ctx.params;
  if (!UUID_RE.test(thread_id)) {
    return NextResponse.json(
      { error: "thread_id must be a uuid" },
      { status: 400 },
    );
  }

  let body: { content?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "expected application/json" },
      { status: 400 },
    );
  }
  const content = typeof body.content === "string" ? body.content.trim() : "";
  if (!content) {
    return NextResponse.json(
      { error: "content is required" },
      { status: 400 },
    );
  }
  if (content.length > MAX_LEN) {
    return NextResponse.json(
      { error: `content exceeds ${MAX_LEN} chars` },
      { status: 400 },
    );
  }

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // Thread ownership check: RLS on chat_thread already gates per-user
  // reads, so an unowned thread_id simply returns null and we 404.
  // Belt-and-braces: also assert user_id matches; an attacker swapping
  // their own thread for another user's would still be blocked by RLS,
  // but the explicit check makes the failure mode unambiguous.
  const threadRes = await supabase
    .from("chat_thread")
    .select("id, user_id, goal_id")
    .eq("id", thread_id)
    .maybeSingle<ThreadRow>();
  if (threadRes.error) {
    return NextResponse.json(
      { error: `thread lookup failed: ${threadRes.error.message}` },
      { status: 500 },
    );
  }
  if (!threadRes.data) {
    return NextResponse.json({ error: "thread not found" }, { status: 404 });
  }
  if (threadRes.data.user_id !== user.id) {
    // Should be unreachable — RLS on the SELECT above filters it out
    // — but defending it explicitly keeps the contract readable.
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  // Insert user message (role='user'). RLS WITH CHECK on chat_message
  // walks the thread join, which we just confirmed; this insert is
  // a green-light path.
  const userInsert = await supabase
    .from("chat_message")
    .insert({
      thread_id,
      role: "user",
      content,
    })
    .select(
      "id, thread_id, role, content, tool_call, surface_event_id, run_id, created_at",
    )
    .single<ChatMessageRow>();
  if (userInsert.error || !userInsert.data) {
    return NextResponse.json(
      {
        error: `failed to insert user message: ${userInsert.error?.message ?? "no row"}`,
      },
      { status: 500 },
    );
  }

  // TODO(slice-2f): dispatch an agent run here.
  //
  // Once Slice 2f refactors CareerOps onto the engine primitive,
  // this is where we enqueue the run with the user's nudge text as
  // additional context. The run will (a) call ui_set_data /
  // ui_patch via system/ui.py to populate the surface, and (b) post
  // its own chat replies via system/chat.post_agent_message — when
  // the agent's `ui_*` tool call is paired with a chat reply, both
  // land in ONE database transaction (atomicity rule, exercised by
  // _persist_mutation's chat_message_kwargs).
  //
  // For Slice 2e we just stub the dispatch with a static
  // acknowledgement so the rail shows feedback. The shape of the
  // real call is roughly:
  //
  //   await dispatchRun({
  //     user_id: user.id,
  //     goal_id: threadRes.data.goal_id,
  //     product: <derived from goal/thread>,
  //     thread_id,
  //     nudge: content,
  //   });
  //
  // The runtime path (system/run.py + the Python subprocess shape
  // already used by /api/career-ops/run/route.ts) is the model.

  const agentInsert = await supabase
    .from("chat_message")
    .insert({
      thread_id,
      role: "agent",
      content: "Got it — running...",
    })
    .select(
      "id, thread_id, role, content, tool_call, surface_event_id, run_id, created_at",
    )
    .single<ChatMessageRow>();
  if (agentInsert.error || !agentInsert.data) {
    // Don't fail the request — the user message is already in the DB.
    // Surface the partial in logs; the rail just won't see the stub
    // ack but the realtime echo of the user message will still arrive.
    console.warn(
      "[chat] agent ack insert failed:",
      agentInsert.error?.message,
    );
    return NextResponse.json({
      user_message: userInsert.data,
    });
  }

  return NextResponse.json({
    user_message: userInsert.data,
    agent_message: agentInsert.data,
  });
}
