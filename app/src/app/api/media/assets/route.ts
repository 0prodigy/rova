/**
 * GET /api/media/assets — list the authenticated user's media assets.
 *
 * Ticket: T-W5-03a.
 * Query params:
 *   kind?   image | gif | video
 *   limit?  default 20, max 100
 *   cursor? id of the last row on the previous page
 *
 * Re-signs any expired URLs inline before returning.
 */

import { NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { resignStoragePath } from "@/lib/media/storage";
import type { MediaAsset } from "@/lib/media/types";

export async function GET(request: Request) {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const url = new URL(request.url);
  const kind = url.searchParams.get("kind");
  const limitRaw = Number(url.searchParams.get("limit") ?? 20);
  const limit = Math.max(1, Math.min(100, isNaN(limitRaw) ? 20 : limitRaw));
  const cursor = url.searchParams.get("cursor");

  const supabase = createServiceClient();
  let query = supabase
    .from("media_assets")
    .select("*")
    .eq("user_id", auth.id)
    .neq("status", "deleted")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (kind && (kind === "image" || kind === "gif" || kind === "video")) {
    query = query.eq("kind", kind);
  }

  if (cursor) {
    // Use the cursor's created_at to paginate — simpler than compound cursor.
    const { data: anchor } = await supabase
      .from("media_assets")
      .select("created_at")
      .eq("id", cursor)
      .eq("user_id", auth.id)
      .maybeSingle();
    if (anchor?.created_at) {
      query = query.lt("created_at", anchor.created_at);
    }
  }

  const { data, error } = await query;
  if (error) {
    console.error("[media/assets] list failed:", error.message);
    return NextResponse.json(
      { error: "Failed to list media assets" },
      { status: 500 }
    );
  }

  // Re-sign any URLs that have expired.
  const now = Date.now();
  const rows = (data ?? []) as MediaAsset[];
  const refreshed = await Promise.all(
    rows.map(async (row) => {
      if (row.status !== "ready" || !row.storage_path) return row;
      const expiresAt = row.signed_url_expires_at
        ? new Date(row.signed_url_expires_at).getTime()
        : 0;
      // Re-sign if expired or within 30 min of expiry.
      if (expiresAt - now < 30 * 60 * 1000) {
        const signed = await resignStoragePath(row.storage_path);
        if (signed) {
          await supabase
            .from("media_assets")
            .update({
              signed_url: signed.signed_url,
              signed_url_expires_at: signed.signed_url_expires_at.toISOString(),
            })
            .eq("id", row.id);
          return {
            ...row,
            signed_url: signed.signed_url,
            signed_url_expires_at: signed.signed_url_expires_at.toISOString(),
          };
        }
      }
      return row;
    })
  );

  return NextResponse.json({
    items: refreshed,
    next_cursor: refreshed.length === limit ? refreshed[refreshed.length - 1].id : null,
  });
}
