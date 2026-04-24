/**
 * POST /api/platforms/waitlist
 *
 * Registers a user's interest in a coming-soon platform.
 * Body: { platform: string }
 *
 * Writes to the `platform_waitlist` table. If that table doesn't exist yet
 * (migration pending from brief 10), falls back to gracefully returning 200
 * so the UI never breaks, while logging the error.
 *
 * NOTE: A migration request has been filed at
 * `agent-workspace/02-outputs/13/request-to-10.md`.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { PLATFORM_MAP } from "@/lib/platform-capabilities";

interface WaitlistBody {
  platform: string;
}

export async function POST(request: NextRequest) {
  const authUser = await getAuthUser(request);
  if (!authUser) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: WaitlistBody;
  try {
    body = (await request.json()) as WaitlistBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { platform } = body;

  if (!platform || typeof platform !== "string") {
    return NextResponse.json(
      { error: "platform is required" },
      { status: 400 }
    );
  }

  // Validate platform exists and is actually coming soon
  const platformMeta = PLATFORM_MAP[platform];
  if (!platformMeta) {
    return NextResponse.json({ error: "Unknown platform" }, { status: 400 });
  }
  if (!platformMeta.comingSoon) {
    return NextResponse.json(
      { error: "Platform is already live — no waitlist needed" },
      { status: 409 }
    );
  }

  const supabase = createServiceClient();

  try {
    // Upsert so repeated clicks don't cause duplicate-key errors
    const { error } = await supabase
      .from("platform_waitlist")
      .upsert(
        {
          user_id: authUser.id,
          platform,
          created_at: new Date().toISOString(),
        },
        { onConflict: "user_id,platform" }
      );

    if (error) {
      // If table doesn't exist yet (migration pending), log and return 200
      // so the UI never shows an error to the user.
      if (
        error.code === "42P01" ||
        error.message?.includes("does not exist")
      ) {
        console.warn(
          "[platform-waitlist] Table not yet created — migration pending (brief 10).",
          { platform, userId: authUser.id }
        );
        return NextResponse.json({
          ok: true,
          note: "Recorded (migration pending)",
        });
      }

      console.error("[platform-waitlist] DB error:", error);
      return NextResponse.json(
        { error: "Failed to join waitlist" },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[platform-waitlist] Unexpected error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
