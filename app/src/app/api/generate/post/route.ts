import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { generatePost } from "@/lib/ai";

export async function POST(request: Request) {
  const authUser = await getAuthUser(request);
  if (!authUser) return unauthorizedResponse();

  try {
    const body = await request.json();
    const { topic, platform } = body;

    if (!topic || !platform) {
      return Response.json(
        { error: "topic and platform are required" },
        { status: 400 }
      );
    }

    const supabase = createServiceClient();
    const { data: persona } = await supabase
      .from("personas")
      .select("persona_data")
      .eq("user_id", authUser.id)
      .eq("platform", platform)
      .single();

    if (!persona?.persona_data) {
      return Response.json(
        { error: "No persona found. Connect an account and fetch insights first." },
        { status: 400 }
      );
    }

    const generated = await generatePost(topic, persona.persona_data, platform);

    return Response.json({
      topic,
      platform,
      generated: [
        {
          content: generated.content,
          explanation: generated.reasoning,
          hashtags: generated.hashtags,
        },
      ],
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to generate post";
    return Response.json({ error: message }, { status: 500 });
  }
}
