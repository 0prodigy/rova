// Phase 2 Slice 2f / commit 3 — POST /api/chat/[thread_id]/message
//
// Auth-gated message-post endpoint backing the chat rail at
// /g/[goal_id]. Two paths now:
//
//  1. HITL response — body carries
//     `tool_call: {name: 'hitl_response', args: {form, value}}`. We
//     insert the user message (with tool_call recorded), look up the
//     awaiting-human agent_run for this thread's user/goal, and
//     re-dispatch scripts/seo-audit.py with the user's chosen
//     max_pages + the existing audit_id from the surface's data
//     section. The agent emits ui_* / chat acks as the crawl runs.
//
//  2. Free-text URL — body has just `content`. We classify: if it
//     contains a URL, fire the SEO audit with `--ask-max-pages` so
//     the agent emits a max_pages Form before crawling. Anything
//     else returns a stub ack ("I can audit a website if you paste
//     a URL.") — full chat-driven re-routing is Phase 2.5.
//
// The chat ack the agent posts via system.chat.post_agent_message
// arrives via Realtime; the rail renders it in lock-step with the
// surface patch.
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
import { dispatchSeoAudit } from "@/lib/seo-audit-dispatch";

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

  let body: {
    content?: unknown;
    tool_call?: { name?: unknown; args?: unknown } | null;
  };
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

  // Slice 2f: tool_call.name === 'hitl_response' marks the user's
  // submission of an agent-emitted Form. Validate the shape early so
  // a malformed payload doesn't slip through to dispatch.
  let toolCall: { name: string; args: Record<string, unknown> } | null = null;
  if (body.tool_call && typeof body.tool_call === "object") {
    const tc = body.tool_call as { name?: unknown; args?: unknown };
    if (typeof tc.name === "string") {
      const args =
        tc.args && typeof tc.args === "object" && !Array.isArray(tc.args)
          ? (tc.args as Record<string, unknown>)
          : {};
      toolCall = { name: tc.name, args };
    }
  }
  const isHitlResponse = toolCall?.name === "hitl_response";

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
      tool_call: toolCall, // null for free-text; populated for HITL submits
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

  // ── HITL-submit branch ────────────────────────────────────────────
  if (isHitlResponse && toolCall) {
    return await handleHitlResponse({
      threadId: thread_id,
      userId: user.id,
      goalId: threadRes.data.goal_id,
      toolCall,
      userMessage: userInsert.data,
      supabase,
    });
  }

  // ── Free-text branch ──────────────────────────────────────────────
  const url = extractFirstUrl(content);
  if (url) {
    return await handleFreeTextUrl({
      threadId: thread_id,
      userId: user.id,
      goalId: threadRes.data.goal_id,
      startUrl: url,
      userMessage: userInsert.data,
      supabase,
    });
  }

  // Non-URL chat: short ack so the rail shows feedback. Full
  // chat-driven product routing is Phase 2.5.
  const agentInsert = await supabase
    .from("chat_message")
    .insert({
      thread_id,
      role: "agent",
      content:
        "I can audit a website if you paste a URL. Try `audit https://example.com`.",
    })
    .select(
      "id, thread_id, role, content, tool_call, surface_event_id, run_id, created_at",
    )
    .single<ChatMessageRow>();
  if (agentInsert.error || !agentInsert.data) {
    console.warn(
      "[chat] agent ack insert failed:",
      agentInsert.error?.message,
    );
    return NextResponse.json({ user_message: userInsert.data });
  }
  return NextResponse.json({
    user_message: userInsert.data,
    agent_message: agentInsert.data,
  });
}

// ── HITL-submit handler ────────────────────────────────────────────────
//
// Reads the awaiting_human agent_run for (user, goal) + the surface
// data section (start_url + audit_id stamped by site_crawl when it
// emitted the Form). Re-dispatches scripts/seo-audit.py with the
// user's chosen max_pages + the existing audit_id so the skill
// resumes the same audits row instead of creating a new one.

type ToolCall = { name: string; args: Record<string, unknown> };
type SupabaseSSR = ReturnType<typeof createClient>;

async function handleHitlResponse(args: {
  threadId: string;
  userId: string;
  goalId: string;
  toolCall: ToolCall;
  userMessage: ChatMessageRow;
  supabase: SupabaseSSR;
}): Promise<NextResponse> {
  const { threadId, userId, goalId, toolCall, userMessage, supabase } = args;
  // goalId is captured for the surface lookup just below, not for the
  // agent_runs lookup (which keys on thread_id — see below).
  const formName = toolCall.args.form;
  const value = toolCall.args.value;
  if (formName !== "max_pages_update" || !value || typeof value !== "object") {
    return NextResponse.json(
      {
        error: `unsupported HITL form: ${typeof formName === "string" ? formName : "<unknown>"}`,
      },
      { status: 400 },
    );
  }
  const maxPagesRaw = (value as Record<string, unknown>).max_pages;
  const maxPages =
    typeof maxPagesRaw === "number" && Number.isFinite(maxPagesRaw)
      ? Math.max(1, Math.min(200, Math.floor(maxPagesRaw)))
      : null;
  if (maxPages === null) {
    return NextResponse.json(
      { error: "hitl_response.args.value.max_pages must be a positive integer" },
      { status: 400 },
    );
  }

  // Fetch the surface for this goal so we can recover start_url +
  // audit_id stamped during the Form emission.
  const surfaceRes = await supabase
    .from("ui_surface")
    .select("id, current_spec")
    .eq("goal_id", goalId)
    .maybeSingle<{ id: string; current_spec: { data?: Record<string, unknown> } }>();
  if (surfaceRes.error || !surfaceRes.data) {
    return NextResponse.json(
      {
        error: `surface lookup failed: ${surfaceRes.error?.message ?? "not found"}`,
      },
      { status: 500 },
    );
  }
  const surfaceData = surfaceRes.data.current_spec.data ?? {};
  const startUrl =
    typeof surfaceData.start_url === "string" && surfaceData.start_url.length > 0
      ? surfaceData.start_url
      : null;
  if (!startUrl) {
    return NextResponse.json(
      { error: "surface data missing start_url; HITL submit cannot resume" },
      { status: 409 },
    );
  }
  const auditId =
    typeof surfaceData.audit_id === "string" && surfaceData.audit_id.length > 0
      ? surfaceData.audit_id
      : undefined;

  // Locate the awaiting-human run for this thread so we can attribute
  // the re-dispatch to it (run_id rides into ui_surface_event +
  // chat_message). Match on agent_runs.thread_id (text column written
  // by system/run.py:open_run) — NOT on goal_id, which open_run leaves
  // null. RLS gates per-user — the row is the caller's. We still pin
  // user_id explicitly as a belt-and-braces guard against an RLS
  // misconfig leaking another tenant's run.
  const runRes = await supabase
    .from("agent_runs")
    .select("id")
    .eq("user_id", userId)
    .eq("thread_id", threadId)
    .eq("status", "awaiting_human")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string }>();
  if (runRes.error) {
    console.warn("[chat] awaiting_human run lookup failed:", runRes.error.message);
  }
  const runId = runRes.data?.id;

  // Fire the re-dispatch. Detached subprocess; route returns now.
  let pid = 0;
  try {
    const dr = dispatchSeoAudit({
      userId,
      goalId,
      threadId,
      startUrl,
      maxPages,
      auditId,
      runId,
      askMaxPages: false,
    });
    pid = dr.pid;
  } catch (exc) {
    console.error("[chat] re-dispatch threw:", exc);
    return NextResponse.json(
      { error: "re-dispatch failed (see server logs)" },
      { status: 500 },
    );
  }

  return NextResponse.json({
    user_message: userMessage,
    dispatched: { pid, max_pages: maxPages, audit_id: auditId ?? null },
  });
}

// ── Free-text URL handler (first-time crawl) ──────────────────────────
//
// Fires scripts/seo-audit.py with --ask-max-pages so the agent's
// first action is to emit a max_pages Form into the surface (HITL
// gate). The user picks 5/25/100 → re-enters the route via
// handleHitlResponse → re-dispatch crawls.
//
// The ack chat message ("Auditing https://...") is inserted here so
// the rail shows immediate feedback; the agent's ui_* + chat acks
// land via Realtime as it runs.

async function handleFreeTextUrl(args: {
  threadId: string;
  userId: string;
  goalId: string;
  startUrl: string;
  userMessage: ChatMessageRow;
  supabase: SupabaseSSR;
}): Promise<NextResponse> {
  const { threadId, userId, goalId, startUrl, userMessage, supabase } = args;

  let pid = 0;
  try {
    const dr = dispatchSeoAudit({
      userId,
      goalId,
      threadId,
      startUrl,
      askMaxPages: true,
    });
    pid = dr.pid;
  } catch (exc) {
    console.error("[chat] dispatch threw:", exc);
    return NextResponse.json(
      { error: "dispatch failed (see server logs)" },
      { status: 500 },
    );
  }

  const agentInsert = await supabase
    .from("chat_message")
    .insert({
      thread_id: threadId,
      role: "agent",
      content: `Got it — auditing ${startUrl}.`,
    })
    .select(
      "id, thread_id, role, content, tool_call, surface_event_id, run_id, created_at",
    )
    .single<ChatMessageRow>();
  if (agentInsert.error || !agentInsert.data) {
    console.warn(
      "[chat] agent ack insert failed:",
      agentInsert.error?.message,
    );
    return NextResponse.json({
      user_message: userMessage,
      dispatched: { pid, start_url: startUrl },
    });
  }
  return NextResponse.json({
    user_message: userMessage,
    agent_message: agentInsert.data,
    dispatched: { pid, start_url: startUrl },
  });
}

// Cheap URL extraction. Looks for the first http(s) token in the
// message text. Covers "audit https://example.com", "https://x.com",
// and "check https://blog.example.com please". Misses bare-domain
// "example.com" — that's intentional; treating bare domains as URLs
// makes false positives easy.
//
// Exported for vitest.
export function extractFirstUrl(content: string): string | null {
  const m = /https?:\/\/[^\s<>"'`]+/i.exec(content);
  if (!m) return null;
  // Trim trailing punctuation that looks like prose tail.
  let url = m[0];
  while (url.length > 8 && /[.,;:!?)\]}>]$/.test(url)) {
    url = url.slice(0, -1);
  }
  return url;
}
