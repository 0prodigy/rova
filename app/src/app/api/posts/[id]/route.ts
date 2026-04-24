import { createServiceClient } from "@/lib/supabase";
import { getUserId, unauthorizedResponse } from "@/lib/auth";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const { id } = await params;
    const body = await request.json();
    const { status, content } = body;

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (status !== undefined) {
      const validStatuses = ["draft", "pending_approval", "approved", "published", "rejected"];
      if (!validStatuses.includes(status)) {
        return Response.json(
          { error: `status must be one of: ${validStatuses.join(", ")}` },
          { status: 400 }
        );
      }
      updates.status = status;
    }

    if (content !== undefined) {
      updates.content = content;
    }

    if (!status && !content) {
      return Response.json({ error: "Provide status and/or content to update" }, { status: 400 });
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("posts")
      .update(updates)
      .eq("id", id)
      .eq("user_id", userId)
      .select("*")
      .single();

    if (error) throw error;
    return Response.json({ post: data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update post";
    return Response.json({ error: message }, { status: 500 });
  }
}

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
      .from("posts")
      .delete()
      .eq("id", id)
      .eq("user_id", userId);

    if (error) throw error;
    return Response.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete post";
    return Response.json({ error: message }, { status: 500 });
  }
}
