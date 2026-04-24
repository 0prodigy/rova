import { createServiceClient } from "@/lib/supabase";
import { getUserId, unauthorizedResponse } from "@/lib/auth";

export async function GET(request: Request) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const { searchParams } = new URL(request.url);
    const platform = searchParams.get("platform");

    if (!platform) {
      return Response.json({ error: "platform query parameter is required" }, { status: 400 });
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("personas")
      .select("*")
      .eq("user_id", userId)
      .eq("platform", platform)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      return Response.json({ persona: null, message: "No persona found for this platform" });
    }

    return Response.json({ persona: data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to fetch persona";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const body = await request.json();
    const { platform } = body;

    if (!platform) {
      return Response.json({ error: "platform is required" }, { status: 400 });
    }

    // TODO: Call AI engine to analyze user's posts and generate persona.
    // For now, return mock persona data.
    const mockPersonaData = {
      tone: "professional yet approachable",
      vocabulary: "tech-savvy, uses industry jargon sparingly",
      style: "concise, thread-friendly, uses line breaks for readability",
      emoji_usage: "minimal, occasional for emphasis",
      topics: ["AI/ML", "startups", "product development"],
      avg_post_length: 180,
      posting_frequency: "2-3 times per day",
    };

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("personas")
      .upsert(
        {
          user_id: userId,
          platform,
          persona_data: mockPersonaData,
          posts_analyzed: 50,
          generated_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,platform", ignoreDuplicates: false }
      )
      .select("*")
      .single();

    if (error) throw error;
    return Response.json({ persona: data }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to generate persona";
    return Response.json({ error: message }, { status: 500 });
  }
}
