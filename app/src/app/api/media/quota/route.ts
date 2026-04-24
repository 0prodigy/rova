/**
 * GET /api/media/quota — current daily media quota for the authenticated user.
 *
 * Tickets: T-W5-03a (image), T-W5-03b (video).
 *
 * Response shape (backwards-compatible with 03a — `quota` is the image quota):
 *   {
 *     quota: { used, limit, tier, allowed },    // image (kind='image')
 *     video: { used_seconds, limit_seconds, tier, allowed, tierAllowed }
 *   }
 *
 * Consumed by the Compose MediaPanel to pre-disable the Generate button when
 * the user has hit their daily cap / is on a tier without video.
 * Authoritative enforcement still lives in POST /api/media/generate.
 */

import { NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { checkMediaQuota, checkVideoQuota } from "@/lib/media/quota";

export async function GET(request: Request) {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const [image, video] = await Promise.all([
    checkMediaQuota(auth.id),
    checkVideoQuota(auth.id, 0),
  ]);

  return NextResponse.json({
    quota: {
      used: image.used,
      limit: image.limit,
      tier: image.tier,
      allowed: image.allowed,
    },
    video: {
      used_seconds: video.used_seconds,
      limit_seconds: video.limit_seconds,
      tier: video.tier,
      tierAllowed: video.tierAllowed,
      allowed: video.allowed,
    },
  });
}
