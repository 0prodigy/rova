/**
 * /api/jobright/contacts
 *   GET  — combine networking_contacts table with mock prospects so the
 *          page is always populated.
 *   POST — insert a manual contact.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";
import { mockContacts } from "@/lib/jobright-mock";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const sb = createServiceClient();
  const { data } = await sb
    .from("networking_contacts")
    .select("*")
    .eq("user_id", userId)
    .order("relevance_score", { ascending: false });
  const merged = [...(data ?? []), ...mockContacts()];
  return NextResponse.json({ contacts: merged });
}

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json();
  const sb = createServiceClient();
  const { data, error } = await sb
    .from("networking_contacts")
    .insert({
      user_id: userId,
      name: body.name,
      title: body.title ?? null,
      company: body.company ?? null,
      profile_url: body.profile_url ?? null,
      source: body.source ?? "manual",
      relevance_score: body.relevance_score ?? null,
      notes: body.notes ?? null,
    })
    .select()
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ contact: data });
}
