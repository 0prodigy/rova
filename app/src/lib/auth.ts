import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

/**
 * MVP auth helper — extracts user ID from x-user-id header.
 * Kept as fallback for development/testing.
 */
export function getUserId(request: Request): string | null {
  return request.headers.get("x-user-id");
}

export function unauthorizedResponse() {
  return Response.json({ error: "Unauthorized" }, { status: 401 });
}

/**
 * Get the authenticated user from Supabase session.
 * Falls back to x-user-id header for dev/testing.
 */
export async function getAuthUser(
  request: Request
): Promise<{ id: string; email?: string } | null> {
  // 1. Try Supabase session from cookies
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      return { id: user.id, email: user.email };
    }
  } catch {
    // Supabase auth failed, fall through to header fallback
  }

  // 2. Fallback: x-user-id header (dev/testing only)
  const headerUserId = request.headers.get("x-user-id");
  if (headerUserId) {
    return { id: headerUserId };
  }

  return null;
}
