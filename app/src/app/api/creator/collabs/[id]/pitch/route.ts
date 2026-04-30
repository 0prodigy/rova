/**
 * POST /api/creator/collabs/[id]/pitch
 *
 * Generate a brand-collab pitch via LiteLLM (rova-exec) and append the result
 * to the collab's pitch_thread. Idempotent on the agent retry semantics: the
 * caller can re-run; each call appends a new pitch with a fresh timestamp.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";
import { litellmChat } from "@/lib/litellm";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

interface PitchOut {
  subject: string;
  body: string;
  proposed_terms: Record<string, unknown>;
}

function parsePitch(content: string): PitchOut {
  let raw = content.trim();
  const fenced = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  if (fenced) raw = fenced[1];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const first = raw.indexOf("{");
    const last = raw.lastIndexOf("}");
    if (first === -1 || last <= first) throw new Error("LLM did not return JSON");
    parsed = JSON.parse(raw.slice(first, last + 1));
  }
  const obj = parsed as Record<string, unknown>;
  return {
    subject: typeof obj.subject === "string" ? obj.subject : "",
    body: typeof obj.body === "string" ? obj.body : "",
    proposed_terms:
      typeof obj.proposed_terms === "object" && obj.proposed_terms !== null
        ? (obj.proposed_terms as Record<string, unknown>)
        : {},
  };
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  const sb = createServiceClient();
  const { data: collab, error: readErr } = await sb
    .from("brand_collabs")
    .select("*")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 });
  if (!collab) return NextResponse.json({ error: "not_found" }, { status: 404 });

  // Pull primary brand_voice_profile for tone (best-effort; not required).
  const { data: voice } = await sb
    .from("brand_voice_profiles")
    .select("name, voice_attributes, archetype, niches")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const sys =
    "You write concise brand-collab outreach for a creator. " +
    "Return ONLY a single JSON object: " +
    '{"subject": str (≤80 chars), "body": str (≤1200 chars, plain text, no emoji), ' +
    '"proposed_terms": {"scope": str, "deliverables": str, "fee_usd": int|null, "exclusivity": str}}.';

  const tone =
    (voice?.voice_attributes as { tone?: string } | null)?.tone ??
    "concise, specific, low-fluff";
  const handle = voice?.name ?? "the creator";

  const user =
    `BRAND: ${collab.brand_name}${collab.brand_url ? ` (${collab.brand_url})` : ""}\n` +
    `CONTACT: ${collab.contact_name ?? "team"}\n` +
    `CREATOR HANDLE: ${handle}\n` +
    `VOICE TONE: ${tone}\n` +
    `ARCHETYPE: ${voice?.archetype ?? "n/a"}\n` +
    `NICHES: ${(voice?.niches ?? []).join(", ")}\n` +
    `PROPOSED TERMS (seed): ${JSON.stringify(collab.proposed_terms ?? {})}\n` +
    "Draft now.";

  let content: string;
  try {
    content = await litellmChat({
      runId: id,
      userId,
      role: "rova-exec",
      messages: [
        { role: "system", content: sys },
        { role: "user", content: user },
      ],
      maxTokens: 900,
      temperature: 0.5,
    });
  } catch (e) {
    return NextResponse.json(
      { error: "llm_failed", detail: e instanceof Error ? e.message : String(e) },
      { status: 502 },
    );
  }

  let pitch: PitchOut;
  try {
    pitch = parsePitch(content);
  } catch (e) {
    return NextResponse.json(
      {
        error: "parse_failed",
        detail: e instanceof Error ? e.message : String(e),
        raw: content.slice(0, 500),
      },
      { status: 502 },
    );
  }

  const existing = Array.isArray(collab.pitch_thread) ? collab.pitch_thread : [];
  const nextThread = [
    ...existing,
    {
      kind: "draft",
      subject: pitch.subject,
      body: pitch.body,
      ts: new Date().toISOString(),
    },
  ];

  const { data: updated, error: writeErr } = await sb
    .from("brand_collabs")
    .update({
      pitch_thread: nextThread,
      proposed_terms:
        Object.keys(pitch.proposed_terms).length > 0
          ? pitch.proposed_terms
          : collab.proposed_terms,
    })
    .eq("id", id)
    .eq("user_id", userId)
    .select()
    .single();
  if (writeErr) return NextResponse.json({ error: writeErr.message }, { status: 500 });

  return NextResponse.json({ collab: updated, pitch });
}
