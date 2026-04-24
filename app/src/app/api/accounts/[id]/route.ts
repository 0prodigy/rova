import { createServiceClient } from "@/lib/supabase";
import { getUserId, unauthorizedResponse } from "@/lib/auth";

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const { id } = await params;
    const supabase = createServiceClient();
    const { error } = await supabase
      .from("social_accounts")
      .delete()
      .eq("id", id)
      .eq("user_id", userId);

    if (error) throw error;
    return Response.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete account";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const { id } = await params;
    const body = await request.json();
    const { access_token, refresh_token, token_expires_at } = body;

    const updates: Record<string, unknown> = {};
    if (access_token !== undefined) updates.access_token = access_token;
    if (refresh_token !== undefined) updates.refresh_token = refresh_token;
    if (token_expires_at !== undefined) updates.token_expires_at = token_expires_at;

    if (Object.keys(updates).length === 0) {
      return Response.json({ error: "No fields to update" }, { status: 400 });
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("social_accounts")
      .update(updates)
      .eq("id", id)
      .eq("user_id", userId)
      .select("id, platform, platform_username, connected_at, is_active, token_expires_at")
      .single();

    if (error) throw error;
    return Response.json({ account: data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update account";
    return Response.json({ error: message }, { status: 500 });
  }
}
