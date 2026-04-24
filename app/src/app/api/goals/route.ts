import { createServiceClient } from "@/lib/supabase";
import { getUserId, unauthorizedResponse } from "@/lib/auth";

/* ── Template defaults ── */
const TEMPLATE_DEFAULTS: Record<string, { metric_name: string; target_value: number; suggested_platforms: string[] }> = {
  grow_followers:       { metric_name: "follower_count",     target_value: 1000, suggested_platforms: ["instagram", "tiktok", "twitter"] },
  increase_engagement:  { metric_name: "engagement_rate_pct", target_value: 5,   suggested_platforms: ["instagram", "linkedin"] },
  build_authority:      { metric_name: "impressions",         target_value: 50000, suggested_platforms: ["linkedin", "twitter"] },
  drive_traffic:        { metric_name: "link_clicks",         target_value: 500,  suggested_platforms: ["linkedin", "twitter"] },
  generate_leads:       { metric_name: "inbound_leads",       target_value: 10,   suggested_platforms: ["linkedin"] },
  brand_awareness:      { metric_name: "impressions",         target_value: 50000, suggested_platforms: ["instagram", "tiktok", "twitter", "linkedin"] },
  get_interviews:       { metric_name: "interview_calls",     target_value: 5,    suggested_platforms: ["linkedin"] },
  land_collabs:         { metric_name: "collab_replies",      target_value: 3,    suggested_platforms: ["instagram", "tiktok"] },
  user_defined:         { metric_name: "custom",              target_value: 0,    suggested_platforms: [] },
};

const VALID_TYPES = Object.keys(TEMPLATE_DEFAULTS);

/* ── GET /api/goals — list goals ── */
export async function GET(request: Request) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  const url = new URL(request.url);
  const statusFilter = url.searchParams.get("status"); // "active" | "all" | "archived"

  try {
    const supabase = createServiceClient();
    let query = supabase
      .from("goals")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (statusFilter && statusFilter !== "all") {
      query = query.eq("status", statusFilter);
    } else if (!statusFilter) {
      // Default: return active + paused (not archived/completed)
      query = query.in("status", ["active", "paused"]);
    }

    const { data, error } = await query;

    // Fallback if 'status' column doesn't exist yet (pre-migration)
    if (error?.message?.includes("status")) {
      const { data: fallback, error: e2 } = await supabase
        .from("goals")
        .select("*")
        .eq("user_id", userId)
        .eq("is_active", true)
        .order("created_at", { ascending: false });
      if (e2) throw e2;
      return Response.json({ goals: fallback });
    }

    if (error) throw error;
    return Response.json({ goals: data, templates: TEMPLATE_DEFAULTS });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to fetch goals";
    return Response.json({ error: message }, { status: 500 });
  }
}

/* ── POST /api/goals — create goal ── */
export async function POST(request: Request) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const body = await request.json();
    const {
      goal_type,
      target_description,
      platforms,
      metric_name,
      target_value,
      deadline,
      config,
      custom_title,
      target_timeframe,
      quiz_answers,
    } = body;

    if (!goal_type || !target_description) {
      return Response.json({ error: "goal_type and target_description are required" }, { status: 400 });
    }

    if (!VALID_TYPES.includes(goal_type)) {
      return Response.json({ error: `Invalid goal_type. Valid: ${VALID_TYPES.join(", ")}` }, { status: 400 });
    }

    const defaults = TEMPLATE_DEFAULTS[goal_type];
    const resolvedPlatforms = Array.isArray(platforms) && platforms.length > 0
      ? platforms
      : defaults.suggested_platforms.slice(0, 1);

    const insertData: Record<string, unknown> = {
      user_id: userId,
      goal_type,
      target_description,
      is_active: true,
      platform: resolvedPlatforms[0] || "linkedin",
      platforms: resolvedPlatforms,
      metric_name: metric_name || defaults.metric_name,
      target_value: target_value ?? defaults.target_value,
      current_value: 0,
      status: "active",
      custom_title: custom_title || null,
      target_timeframe: target_timeframe || "30 days",
      config: {
        ...(config && typeof config === "object" ? config : {}),
        ...(quiz_answers && typeof quiz_answers === "object"
          ? { quiz_answers }
          : {}),
      },
      updated_at: new Date().toISOString(),
    };

    if (deadline) insertData.deadline = deadline;

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("goals")
      .insert(insertData)
      .select("*")
      .single();

    if (error) {
      // Pre-migration fallback: try with only base columns
      if (error.message?.includes("column") || error.code === "42703") {
        const { data: d2, error: e2 } = await supabase
          .from("goals")
          .insert({
            user_id: userId,
            goal_type,
            target_description,
            is_active: true,
          })
          .select("*")
          .single();
        if (e2) throw e2;
        return Response.json({ goal: d2 }, { status: 201 });
      }
      throw error;
    }

    return Response.json({ goal: data }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create goal";
    return Response.json({ error: message }, { status: 500 });
  }
}

/* ── PATCH /api/goals — update goal by id ── */
export async function PATCH(request: Request) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const body = await request.json();
    const { id } = body;

    if (!id) {
      return Response.json({ error: "id is required" }, { status: 400 });
    }

    const allowedFields = [
      "target_description", "platforms", "platform", "metric_name",
      "target_value", "current_value", "deadline", "config",
      "status", "custom_title", "target_timeframe", "is_active",
    ];

    const updates: Record<string, unknown> = {};
    for (const field of allowedFields) {
      if (body[field] !== undefined) updates[field] = body[field];
    }

    // Sync is_active ↔ status
    if (updates.status === "active") updates.is_active = true;
    if (updates.status === "archived" || updates.status === "paused") updates.is_active = false;
    if (updates.is_active === false && !updates.status) updates.status = "archived";
    if (updates.is_active === true && !updates.status) updates.status = "active";

    updates.updated_at = new Date().toISOString();

    if (Object.keys(updates).length <= 1) { // only updated_at
      return Response.json({ error: "No fields to update" }, { status: 400 });
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("goals")
      .update(updates)
      .eq("id", id)
      .eq("user_id", userId)
      .select("*")
      .single();

    if (error) throw error;
    return Response.json({ goal: data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update goal";
    return Response.json({ error: message }, { status: 500 });
  }
}
