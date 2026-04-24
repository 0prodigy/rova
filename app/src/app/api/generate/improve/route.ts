import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { improvePost } from "@/lib/ai";

export async function POST(request: Request) {
  const authUser = await getAuthUser(request);
  if (!authUser) return unauthorizedResponse();

  try {
    const body = await request.json();
    const { draft, platform } = body;

    if (!draft || !platform) {
      return Response.json(
        { error: "draft and platform are required" },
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

    const result = await improvePost(draft, persona.persona_data, platform);

    return Response.json({
      original: draft,
      platform,
      improved: [
        {
          content: result.improved,
          explanation: result.changes,
        },
        ...result.alternatives.map((alt) => ({
          content: alt,
          explanation: "Alternative variation matching your persona.",
        })),
      ],
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to improve draft";
    return Response.json({ error: message }, { status: 500 });
  }
}
