/**
 * /api/jobright/applications
 *   GET  — list applications for current user
 *   POST — create a new application_tracker row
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
    .from("application_tracker")
    .select("*")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ applications: data ?? [] });
}

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json();
  const sb = createServiceClient();
  const { data, error } = await sb
    .from("application_tracker")
    .insert({
      user_id: userId,
      run_id: body.run_id ?? null,
      job_title: body.job_title,
      company: body.company,
      job_url: body.job_url ?? null,
      status: body.status ?? "saved",
      notes: body.notes ?? null,
      next_action_due_at: body.next_action_due_at ?? null,
      last_action_at: new Date().toISOString(),
    })
    .select()
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ application: data });
}
