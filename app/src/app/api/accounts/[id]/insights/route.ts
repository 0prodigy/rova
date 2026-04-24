import { createServiceClient } from "@/lib/supabase";
import { getUserId, unauthorizedResponse } from "@/lib/auth";
import { buildUserInsights } from "@/lib/insights";
import type { Platform } from "@/lib/social";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const { id } = await params;
    const supabase = createServiceClient();

    const { data, error } = await supabase
      .from("social_accounts")
      .select(
        "id, platform, platform_username, insights_data, insights_fetched_at, insights_status"
      )
      .eq("id", id)
      .eq("user_id", userId)
      .single();

    if (error) throw error;

    if (!data) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }

    return Response.json({
      accountId: data.id,
      platform: data.platform,
      platformUsername: data.platform_username,
      status: data.insights_status ?? "pending",
      fetchedAt: data.insights_fetched_at ?? null,
      insights: data.insights_data ?? null,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to fetch insights";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const { id } = await params;
    const supabase = createServiceClient();

    // Fetch the account to get credentials
    const { data: account, error } = await supabase
      .from("social_accounts")
      .select("id, platform, platform_username, access_token, insights_status")
      .eq("id", id)
      .eq("user_id", userId)
      .single();

    if (error) throw error;

    if (!account) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }

    if (account.insights_status === "fetching") {
      return Response.json(
        { error: "Insights are already being fetched" },
        { status: 409 }
      );
    }

    // Fire-and-forget: trigger background insights re-fetch
    buildUserInsights(
      account.id,
      userId,
      account.platform as Platform,
      account.access_token,
      account.platform_username,
    ).catch((err) => {
      console.error("[insights] Background re-fetch failed:", err);
    });

    return Response.json({
      message: "Insights refresh triggered",
      status: "fetching",
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to trigger insights";
    return Response.json({ error: message }, { status: 500 });
  }
}
