import { createServiceClient } from "@/lib/supabase";
import { getUserId, unauthorizedResponse } from "@/lib/auth";

export async function GET(request: Request) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const platform = searchParams.get("platform");

    const supabase = createServiceClient();
    let query = supabase
      .from("posts")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (status) query = query.eq("status", status);
    if (platform) query = query.eq("platform", platform);

    const { data, error } = await query;
    if (error) throw error;

    return Response.json({ posts: data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to fetch posts";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const body = await request.json();
    const { platform, content, original_draft, source } = body;

    if (!platform || !content || !source) {
      return Response.json(
        { error: "platform, content, and source are required" },
        { status: 400 }
      );
    }

    const validSources = ["user_draft", "ai_generated", "ai_improved", "recommendation"];
    if (!validSources.includes(source)) {
      return Response.json(
        { error: `source must be one of: ${validSources.join(", ")}` },
        { status: 400 }
      );
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("posts")
      .insert({
        user_id: userId,
        platform,
        content,
        original_draft: original_draft ?? null,
        source,
        status: "draft",
      })
      .select("*")
      .single();

    if (error) throw error;
    return Response.json({ post: data }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create post";
    return Response.json({ error: message }, { status: 500 });
  }
}
