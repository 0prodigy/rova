/**
 * Dev-mode auth bypass for local Wave F E2E.
 *
 * When NODE_ENV !== "production" AND the request host is localhost (or
 * NEXT_PUBLIC_DEV_USER_ID is set), getUserIdOrDev returns a hardcoded dev
 * user_id instead of forcing a Supabase session. This unblocks UI smoke tests
 * before sign-in flows are wired.
 */
import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

export const DEV_USER_ID =
  process.env.NEXT_PUBLIC_DEV_USER_ID ?? "00000000-0000-0000-0000-000000000001";

function isLocalRequest(req: NextRequest): boolean {
  const host = req.headers.get("host") ?? "";
  return host.startsWith("localhost") || host.startsWith("127.0.0.1");
}

export async function getUserIdOrDev(req: NextRequest): Promise<string | null> {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (user) return user.id;
  if (process.env.NODE_ENV !== "production" && isLocalRequest(req)) {
    return DEV_USER_ID;
  }
  return null;
}
