/**
 * /api/jobright/negotiation
 *   POST {role, location, comp_offer?, leverage?} → {script}
 *
 * Generates a salary negotiation script via LiteLLM. Frame ported from the
 * career-ops MIT framework: open → anchor → trade-room → walk-away → close.
 *
 * Returns 503 if LiteLLM is unreachable. No synthetic fallback.
 */
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { litellmChat } from "@/lib/litellm";

export const runtime = "nodejs";

interface NegotiationBody {
  role?: string;
  location?: string;
  comp_offer?: number | null;
  leverage?: string | null;
}

const SYSTEM_PROMPT = `You are a senior compensation negotiation coach. Output a CONCISE
negotiation script the candidate can read aloud or paste into email. Use this 5-act frame:

1. Opening — gratitude + enthusiasm, anchor on specific package number.
2. Anchor — name a specific counter (TC + base + equity + sign-on).
3. Trade-room — concessions you'd accept (start date, role scope) for higher comp.
4. Walk-away — the line you won't cross + alternative options if not met.
5. Close — affirmative ask + concrete next step + tight timeline.

Keep total script under 250 words. Use plain markdown. No corporate fluff.`;

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: NegotiationBody;
  try {
    body = (await req.json()) as NegotiationBody;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const role = (body.role ?? "").trim();
  const location = (body.location ?? "").trim();
  if (!role) {
    return NextResponse.json({ error: "role required" }, { status: 400 });
  }

  const ctx: string[] = [`Role: ${role}`, `Location: ${location || "unspecified"}`];
  if (body.comp_offer != null && Number.isFinite(body.comp_offer)) {
    ctx.push(`Current offer (TC USD): ${body.comp_offer}`);
  }
  if (body.leverage) {
    ctx.push(`Candidate leverage: ${body.leverage}`);
  }

  try {
    const script = await litellmChat({
      runId: randomUUID(),
      userId,
      role: "rova-exec",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: ctx.join("\n") },
      ],
      maxTokens: 700,
      temperature: 0.4,
    });
    return NextResponse.json({ script });
  } catch (e) {
    return NextResponse.json(
      {
        error:
          e instanceof Error
            ? `LLM gateway unavailable: ${e.message}`
            : "LLM gateway unavailable",
      },
      { status: 503 },
    );
  }
}
