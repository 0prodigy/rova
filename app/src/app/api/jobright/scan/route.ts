/**
 * /api/jobright/scan
 *   POST — fire a goal-start event with goal_kind='portal_scan'. The rova-agent
 *          LangGraph executor picks this up and runs the new portals_scan tool
 *          which iterates `companies` rows and dispatches to greenhouse_search /
 *          lever_search / workday_search per row.
 *
 * Real DB rows: agent_runs + agent_observations + (eventually) jobs +
 * match_scores. No fixtures.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";

export const runtime = "nodejs";

const AGENT_URL = process.env.ROVA_AGENT_URL ?? "http://localhost:8000";

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let archetype: string | null = null;
  try {
    const body = (await req.json().catch(() => ({}))) as { archetype?: string };
    if (typeof body.archetype === "string" && body.archetype) {
      archetype = body.archetype;
    }
  } catch {
    /* body optional */
  }

  try {
    const r = await fetch(`${AGENT_URL}/api/goals/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: userId,
        goal_kind: "portal_scan",
        goal_prompt:
          "Scan curated career portals for fresh job postings matching my profile. " +
          "Use the portals_scan tool to dispatch to greenhouse / lever / workday adapters " +
          "per company in the seeded `companies` registry.",
        required_values: archetype ? { archetype } : {},
      }),
    });
    const text = await r.text();
    try {
      return NextResponse.json(JSON.parse(text), { status: r.status });
    } catch {
      return NextResponse.json(
        {
          error: "agent_error",
          status: r.status,
          message: text.slice(0, 500),
        },
        { status: r.status >= 400 ? r.status : 502 },
      );
    }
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
}
