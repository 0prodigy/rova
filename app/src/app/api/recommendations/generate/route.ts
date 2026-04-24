import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { generateRecommendations, type Goal } from "@/lib/ai";

export async function POST(request: Request) {
  const authUser = await getAuthUser(request);
  if (!authUser) return unauthorizedResponse();

  try {
    const body = await request.json();
    const { platform } = body;

    if (!platform) {
      return Response.json(
        { error: "platform is required" },
        { status: 400 }
      );
    }

    const supabase = createServiceClient();

    // Fetch persona for the platform
    const { data: persona } = await supabase
      .from("personas")
      .select("persona_data")
      .eq("user_id", authUser.id)
      .eq("platform", platform)
      .single();

    if (!persona?.persona_data) {
      return Response.json(
        { error: "No persona found. Fetch insights for this account first." },
        { status: 400 }
      );
    }

    // Fetch active goals
    const { data: goals } = await supabase
      .from("goals")
      .select("goal_type, target_description")
      .eq("user_id", authUser.id)
      .eq("is_active", true);

    // Use default goal if none set
    const activeGoals: Goal[] =
      goals && goals.length > 0
        ? goals
        : [
            {
              goal_type: "increase_engagement",
              target_description:
                "Get more likes and comments on posts. Target: 100+ likes per post.",
            },
          ];

    // Fetch recent posts from insights for context
    const { data: account } = await supabase
      .from("social_accounts")
      .select("insights_data")
      .eq("user_id", authUser.id)
      .eq("platform", platform)
      .single();

    const recentPosts: string[] = [];
    if (account?.insights_data?.recentPosts) {
      for (const post of account.insights_data.recentPosts.slice(0, 10)) {
        if (post.text) recentPosts.push(post.text);
      }
    }

    // Generate recommendations via LLM
    const recommendations = await generateRecommendations(
      persona.persona_data,
      activeGoals,
      platform,
      recentPosts
    );

    // Store recommendations in the database
    const rows = recommendations.map((rec) => ({
      user_id: authUser.id,
      platform,
      content: rec.content,
      reasoning: `${rec.reasoning}\n\nGoal alignment: ${rec.goalAlignment}`,
      status: "pending",
      created_at: new Date().toISOString(),
    }));

    const { data: inserted, error: insertErr } = await supabase
      .from("recommendations")
      .insert(rows)
      .select("*");

    if (insertErr) throw insertErr;

    return Response.json({
      message: `Generated ${recommendations.length} recommendations`,
      recommendations: inserted,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to generate recommendations";
    return Response.json({ error: message }, { status: 500 });
  }
}
