/**
 * /api/jobright/extension/save
 *   POST — receives {url, title?, company?, jd_text?} from the Chrome extension,
 *          inserts a "saved" application row, and kicks off a tailor-this-job
 *          goal on the rova-agent backend.
 *
 * CORS: open for any origin so the extension can call from arbitrary tabs.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";

const AGENT_URL = process.env.ROVA_AGENT_URL ?? "http://localhost:8000";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: CORS_HEADERS });
  }
  const body = await req.json();
  const { url, title = "Job from extension", company = "Unknown", jd_text = "" } = body ?? {};
  if (!url) {
    return NextResponse.json({ error: "url required" }, { status: 400, headers: CORS_HEADERS });
  }

  const sb = createServiceClient();
  // best-effort: get primary resume to feed the goal
  const { data: primaryResume } = await sb
    .from("user_resumes")
    .select("raw_text")
    .eq("user_id", userId)
    .eq("is_primary", true)
    .maybeSingle();

  // Kick off a tailor goal (best-effort; UI keeps working if backend is offline).
  let runId: string | null = null;
  try {
    const r = await fetch(`${AGENT_URL}/api/goals/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: userId,
        goal_kind: "career",
        goal_prompt:
          `Tailor my resume + draft a cover letter for this job: ${title} at ${company}.`,
        required_values: {
          job_url: url,
          job_title: title,
          company,
          jd_text,
          resume: primaryResume?.raw_text ?? "",
        },
      }),
    });
    const json = await r.json().catch(() => ({}));
    runId = json?.run_id ?? null;
  } catch {
    runId = null;
  }

  const { data: app } = await sb
    .from("application_tracker")
    .insert({
      user_id: userId,
      run_id: runId,
      job_title: title,
      company,
      job_url: url,
      status: "saved",
      notes: jd_text ? jd_text.slice(0, 4000) : null,
      last_action_at: new Date().toISOString(),
    })
    .select()
    .single();

  return NextResponse.json(
    { ok: true, run_id: runId, application: app },
    { headers: CORS_HEADERS },
  );
}
