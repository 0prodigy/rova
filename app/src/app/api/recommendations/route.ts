import { createServiceClient } from "@/lib/supabase";
import { getUserId, unauthorizedResponse } from "@/lib/auth";

export async function GET(request: Request) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("recommendations")
      .select("*, goals(goal_type, target_description)")
      .eq("user_id", userId)
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (error) throw error;
    return Response.json({ recommendations: data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to fetch recommendations";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const body = await request.json();
    const { id, status } = body;

    if (!id || !status) {
      return Response.json({ error: "id and status are required" }, { status: 400 });
    }

    if (!["accepted", "dismissed"].includes(status)) {
      return Response.json(
        { error: "status must be 'accepted' or 'dismissed'" },
        { status: 400 }
      );
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("recommendations")
      .update({ status })
      .eq("id", id)
      .eq("user_id", userId)
      .select("*")
      .single();

    if (error) throw error;
    return Response.json({ recommendation: data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update recommendation";
    return Response.json({ error: message }, { status: 500 });
  }
}
