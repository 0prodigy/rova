import { createServiceClient } from "@/lib/supabase";
import { getUserId, unauthorizedResponse } from "@/lib/auth";
import { verifyCredentials } from "@/lib/bluesky";
import { buildUserInsights } from "@/lib/insights";
import type { Platform } from "@/lib/social";

export async function GET(request: Request) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("social_accounts")
      .select("id, platform, platform_username, connected_at, is_active, token_expires_at, insights_status, insights_fetched_at, insights_data")
      .eq("user_id", userId)
      .order("connected_at", { ascending: false });

    if (error) throw error;
    return Response.json({ accounts: data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to fetch accounts";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const userId = getUserId(request);
  if (!userId) return unauthorizedResponse();

  try {
    const body = await request.json();
    const { platform, platform_username, access_token, refresh_token, token_expires_at } = body;

    if (!platform || !platform_username || !access_token) {
      return Response.json(
        { error: "platform, platform_username, and access_token are required" },
        { status: 400 }
      );
    }

    // Verify credentials before saving
    if (platform === "bluesky") {
      const verification = await verifyCredentials(platform_username, access_token);
      if (!verification.valid) {
        return Response.json(
          { error: `Credential verification failed: ${verification.error}` },
          { status: 400 }
        );
      }
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from("social_accounts")
      .insert({
        user_id: userId,
        platform,
        platform_username,
        access_token,
        refresh_token: refresh_token ?? null,
        token_expires_at: token_expires_at ?? null,
        insights_status: "pending",
      })
      .select("id, platform, platform_username, connected_at, is_active")
      .single();

    if (error) throw error;

    // Fire-and-forget: trigger background insights fetch
    if (data?.id) {
      buildUserInsights(
        data.id,
        userId,
        platform as Platform,
        access_token,
        platform_username,
      ).catch((err) => {
        console.error("[accounts] Background insights failed:", err);
      });
    }

    return Response.json({ account: data }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create account";
    return Response.json({ error: message }, { status: 500 });
  }
}
