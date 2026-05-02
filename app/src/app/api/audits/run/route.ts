// Phase 2 Slice 2f / commit 4 — POST /api/audits/run
//
// Canonical first-time SEO audit dispatch. Mirrors the existing
// /api/career-ops/run subprocess pattern from Slice 1c, but
// detached/fire-and-forget so the route returns immediately while
// the agent emits ui_* + chat acks via Realtime.
//
// Request body (JSON):
//   {
//     goal_id: uuid,
//     thread_id: uuid,
//     start_url: string,
//     max_pages?: number,    // when omitted, the agent emits the HITL
//                            // Form before crawling (askMaxPages: true)
//     audit_id?: uuid,       // re-dispatch path; reuses the audits row
//     run_id?: uuid          // optional caller-minted agent_runs.id
//   }
//
// Auth: SSR session JWT; user_id is derived from cookies (NOT body)
// so a caller can't run audits as someone else.
//
// Returns: { ok: true, dispatched: { pid }, dry_run: bool }
//   * The actual audit_id is NOT returned synchronously — site_crawl
//     mints (or reuses) it inside the subprocess, then stamps it
//     into the surface's data.audit_id. The page route reads from
//     ui_surface for the live state.

import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { dispatchSeoAudit } from "@/lib/seo-audit-dispatch";
import { checkRunGate } from "@/lib/run-gate";

// Product slug — matches `agent_runs.product_surface` writes from
// `system/run.py:open_run` (which reads `Product.slug` for SEO Auditor).
// Must stay in lockstep with `products/seo_auditor/product.py:slug`.
const SEO_AUDITOR_PRODUCT_SLUG = "seo-auditor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const HTTP_URL_RE = /^https?:\/\/[^\s<>"'`]+$/i;

export async function POST(req: NextRequest) {
  let body: {
    goal_id?: unknown;
    thread_id?: unknown;
    start_url?: unknown;
    max_pages?: unknown;
    audit_id?: unknown;
    run_id?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "expected application/json" },
      { status: 400 },
    );
  }

  const goalId = typeof body.goal_id === "string" ? body.goal_id : "";
  const threadId = typeof body.thread_id === "string" ? body.thread_id : "";
  const startUrl =
    typeof body.start_url === "string" ? body.start_url.trim() : "";

  if (!UUID_RE.test(goalId)) {
    return NextResponse.json(
      { error: "goal_id must be a uuid" },
      { status: 400 },
    );
  }
  if (!UUID_RE.test(threadId)) {
    return NextResponse.json(
      { error: "thread_id must be a uuid" },
      { status: 400 },
    );
  }
  if (!HTTP_URL_RE.test(startUrl)) {
    return NextResponse.json(
      { error: "start_url must be an http(s) URL" },
      { status: 400 },
    );
  }

  let maxPages: number | undefined;
  if (body.max_pages !== undefined && body.max_pages !== null) {
    if (
      typeof body.max_pages !== "number" ||
      !Number.isFinite(body.max_pages) ||
      body.max_pages < 1
    ) {
      return NextResponse.json(
        { error: "max_pages must be a positive integer" },
        { status: 400 },
      );
    }
    maxPages = Math.min(200, Math.floor(body.max_pages));
  }

  let auditId: string | undefined;
  if (body.audit_id !== undefined && body.audit_id !== null) {
    if (typeof body.audit_id !== "string" || !UUID_RE.test(body.audit_id)) {
      return NextResponse.json(
        { error: "audit_id must be a uuid" },
        { status: 400 },
      );
    }
    auditId = body.audit_id;
  }

  let runId: string | undefined;
  if (body.run_id !== undefined && body.run_id !== null) {
    if (typeof body.run_id !== "string" || !UUID_RE.test(body.run_id)) {
      return NextResponse.json(
        { error: "run_id must be a uuid" },
        { status: 400 },
      );
    }
    runId = body.run_id;
  }

  // Auth: derive user_id from session, never body. RLS gates the
  // chat_thread + ui_surface lookups below; a caller using someone
  // else's thread_id sees 0 rows and 404s.
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // Verify the thread belongs to this user + matches goal_id.
  const threadRes = await supabase
    .from("chat_thread")
    .select("id, user_id, goal_id")
    .eq("id", threadId)
    .maybeSingle<{ id: string; user_id: string; goal_id: string }>();
  if (threadRes.error) {
    return NextResponse.json(
      { error: `thread lookup failed: ${threadRes.error.message}` },
      { status: 500 },
    );
  }
  if (!threadRes.data) {
    return NextResponse.json({ error: "thread not found" }, { status: 404 });
  }
  if (threadRes.data.goal_id !== goalId || threadRes.data.user_id !== user.id) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  // ── Plan-cap gate ───────────────────────────────────────────────────
  // Slice 2g-billing/4. Mirror of system/billing.py:RunGate.check on the
  // request path. On deny we return 402 with an upgrade pointer the
  // client renders as "you've hit your plan cap; upgrade or wait until
  // next period." The agent_runs row is opened inside the subprocess
  // via system.run.open_run AFTER this route returns, so the count
  // here is "runs already started this period" — which is the correct
  // semantic. See app/src/lib/run-gate.ts for the parity contract.
  const gate = await checkRunGate(supabase, user.id, SEO_AUDITOR_PRODUCT_SLUG);
  if (gate.kind === "deny") {
    return NextResponse.json(
      {
        error: gate.reason,
        upgrade_url: "/settings#plans",
        plan: gate.plan_slug,
        runs_used: gate.runs_used,
        run_cap: gate.run_cap,
        period_start: gate.period_start,
      },
      { status: 402 },
    );
  }

  let pid = 0;
  try {
    const dr = dispatchSeoAudit({
      userId: user.id,
      goalId,
      threadId,
      startUrl,
      maxPages,
      auditId,
      runId,
      askMaxPages: maxPages === undefined && !auditId,
    });
    pid = dr.pid;
  } catch (exc) {
    console.error("[audits/run] dispatch threw:", exc);
    return NextResponse.json(
      { error: "dispatch failed (see server logs)" },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    dispatched: { pid },
    dry_run: process.env.ROVA_DRY_RUN_DISPATCH === "1",
  });
}
