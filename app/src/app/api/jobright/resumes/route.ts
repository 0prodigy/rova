/**
 * /api/jobright/resumes
 *   GET   — list current user's resumes
 *   POST  — upload (multipart/form-data with field "file"; or JSON {name, raw_text})
 *
 * Files are stored in the Supabase "resumes" bucket; metadata in user_resumes.
 * Auth uses dev-fallback when running locally outside production.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const sb = createServiceClient();
  const { data, error } = await sb
    .from("user_resumes")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ resumes: data ?? [] });
}

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const sb = createServiceClient();
  const contentType = req.headers.get("content-type") ?? "";

  let name = "Untitled resume";
  let rawText: string | null = null;
  let storagePath: string | null = null;
  let source: "upload" | "paste" | "generated" = "paste";
  let setPrimary = false;

  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("file");
    name = String(form.get("name") ?? (file instanceof File ? file.name : name));
    setPrimary = String(form.get("is_primary") ?? "false") === "true";
    if (file instanceof File) {
      source = "upload";
      const buf = Buffer.from(await file.arrayBuffer());
      const resumeId = crypto.randomUUID();
      const ext = file.name.split(".").pop() || "bin";
      storagePath = `${userId}/${resumeId}.${ext}`;
      const up = await sb.storage
        .from("resumes")
        .upload(storagePath, buf, { contentType: file.type, upsert: true });
      if (up.error) {
        return NextResponse.json({ error: up.error.message }, { status: 500 });
      }
      // best-effort raw_text for txt
      if (file.type.startsWith("text/")) {
        rawText = buf.toString("utf-8");
      }
    } else if (typeof form.get("raw_text") === "string") {
      rawText = String(form.get("raw_text"));
    }
  } else {
    const body = await req.json().catch(() => ({}));
    name = body.name ?? name;
    rawText = body.raw_text ?? null;
    setPrimary = !!body.is_primary;
    source = body.source ?? "paste";
  }

  // very rough ATS heuristic — server-side stub until a real scorer ships
  const atsScore = atsHeuristic(rawText ?? "");

  const { data, error } = await sb
    .from("user_resumes")
    .insert({
      user_id: userId,
      name,
      source,
      storage_path: storagePath,
      raw_text: rawText,
      ats_score: atsScore,
      is_primary: setPrimary,
    })
    .select()
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (setPrimary && data) {
    // demote others
    await sb
      .from("user_resumes")
      .update({ is_primary: false })
      .eq("user_id", userId)
      .neq("id", data.id);
  }

  // Fire-and-forget: tell the agent a new resume landed so it can compute
  // match_scores. Pattern matches mark-sent/route.ts — graceful degrade if
  // INNGEST_EVENT_KEY is unset, never block the upload response.
  if (data) {
    const inngestEventKey = process.env.INNGEST_EVENT_KEY;
    if (!inngestEventKey) {
      console.warn("[resumes] INNGEST_EVENT_KEY not set; skipping rova/resume.uploaded dispatch");
    } else {
      const inngestUrl = process.env.INNGEST_BASE_URL ?? "https://inn.gs/e";
      const payload = {
        name: "rova/resume.uploaded",
        id: `${data.id}:uploaded:${Date.now()}`,
        data: { user_id: userId, resume_id: data.id },
      };
      try {
        const resp = await fetch(`${inngestUrl}/${inngestEventKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!resp.ok) {
          console.error("[resumes] Inngest dispatch failed:", await resp.text());
        }
      } catch (e) {
        console.error("[resumes] Inngest dispatch error:", e);
      }
    }
  }

  return NextResponse.json({ resume: data });
}

function atsHeuristic(text: string): number {
  if (!text) return 0;
  const len = text.length;
  let score = 30;
  if (len > 800) score += 15;
  if (len > 2500) score += 15;
  const keywords = [
    "experience", "skills", "education", "summary",
    "led", "shipped", "built", "managed", "%",
  ];
  for (const k of keywords) if (text.toLowerCase().includes(k)) score += 4;
  return Math.min(98, Math.max(0, score));
}
