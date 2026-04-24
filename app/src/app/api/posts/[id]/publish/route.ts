// T-P0: Zernio publish removed (ADR-021). Copy-content mode only (ADR-031).
// Automated publishing lands in P5 with platform adapter tiles.
import { createServiceClient } from "@/lib/supabase";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const { id } = await params;
    const supabase = createServiceClient();

    const { data: post, error: fetchError } = await supabase
      .from("posts")
      .select("*")
      .eq("id", id)
      .eq("user_id", user.id)
      .single();

    if (fetchError || !post) {
      return Response.json({ error: "Post not found" }, { status: 404 });
    }

    if (post.status !== "approved") {
      return Response.json(
        { error: "Post must be approved before publishing" },
        { status: 400 }
      );
    }

    // Copy-content mode: user confirms they sent it; we mark published.
    // Automated platform posting lands in P5 (ADR-021, ADR-031).
    const platformPostId = `copy_confirmed_${post.platform}_${Date.now()}`;

    const { data: updated, error: updateError } = await supabase
      .from("posts")
      .update({
        status: "published",
        platform_post_id: platformPostId,
        published_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("user_id", user.id)
      .select("*")
      .single();

    if (updateError) throw updateError;
    return Response.json({ post: updated });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to publish post";
    return Response.json({ error: message }, { status: 500 });
  }
}
