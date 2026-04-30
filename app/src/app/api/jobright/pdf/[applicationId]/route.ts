/**
 * /api/jobright/pdf/[applicationId]
 *   POST → fires a goal that calls the rova-agent `pdf_render` tool to
 *          produce an ATS-optimized resume PDF tailored to the application's
 *          job. The tool uploads the result to the `resumes` Supabase storage
 *          bucket and returns a signed URL.
 *
 * The Playwright-based renderer ships in rova-agent
 * (rova_agent.tools.registry.pdf_render). When the rova-agent is unreachable
 * or the tool reports failure, we return 503 with the upstream message; we
 * never synthesize a fallback PDF.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";

const ROVA_AGENT_URL = process.env.ROVA_AGENT_URL ?? "http://localhost:8000";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ applicationId: string }> },
) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { applicationId } = await params;
  const sb = createServiceClient();

  const { data: app } = await sb
    .from("application_tracker")
    .select("id, user_id, job_title, company, job_url, notes")
    .eq("id", applicationId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!app) {
    return NextResponse.json({ error: "application not found" }, { status: 404 });
  }

  const { data: resumeRow } = await sb
    .from("user_resumes")
    .select("id, raw_text, storage_path")
    .eq("user_id", userId)
    .eq("is_primary", true)
    .limit(1)
    .maybeSingle();
  if (!resumeRow?.id) {
    return NextResponse.json(
      { error: "no primary resume — upload one first" },
      { status: 412 },
    );
  }

  // Hand off to rova-agent. The tool is responsible for rendering, uploading
  // to the `resumes` bucket, and returning a signed URL.
  let url: string | null = null;
  try {
    const r = await fetch(`${ROVA_AGENT_URL}/tools/pdf_render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: userId,
        application_id: app.id,
        resume_id: resumeRow.id,
        resume_text: resumeRow.raw_text ?? "",
        job_title: app.job_title,
        company: app.company,
        job_url: app.job_url,
        jd_text: app.notes ?? "",
      }),
    });
    const j = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!r.ok || !j.url) {
      return NextResponse.json(
        {
          error:
            j.error ?? `pdf_render tool unavailable (HTTP ${r.status}). The rova-agent renderer must be running.`,
        },
        { status: 503 },
      );
    }
    url = j.url;
  } catch (e) {
    return NextResponse.json(
      {
        error:
          e instanceof Error
            ? `rova-agent unreachable: ${e.message}`
            : "rova-agent unreachable",
      },
      { status: 503 },
    );
  }

  return NextResponse.json({ url });
}
