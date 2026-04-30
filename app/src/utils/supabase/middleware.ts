import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const updateSession = async (request: NextRequest) => {
  let supabaseResponse = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabase = createServerClient(
    supabaseUrl!,
    supabaseKey!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    },
  );

  // Refresh the session (important for token refresh)
  const { data: { user: supabaseUser } } = await supabase.auth.getUser();

  // Dev/test fallback: allow x-user-id header to stand in for a session.
  // Parity with lib/auth.ts which does the same for API routes.
  // Production (NODE_ENV=production) never honors this header.
  const devUserHeader = request.headers.get("x-user-id");
  const allowDevFallback =
    process.env.NODE_ENV !== "production" && !!devUserHeader;
  const user = supabaseUser ?? (allowDevFallback ? { id: devUserHeader! } : null);

  const { pathname } = request.nextUrl;

  // Public routes that don't require auth
  const isPublicRoute =
    pathname === "/" ||
    pathname.startsWith("/auth/") ||
    pathname.startsWith("/api/waitlist");

  // Post-pivot (T-P0): /dashboard is stale pre-pivot UI.
  // Authenticated users land on /jobright, which is the product home and
  // routes itself to /jobright/onboarding (first run) vs /jobright/matches
  // (returning user) based on whether a resume is on file.

  // Gate authenticated app surfaces. Both /dashboard (legacy) and /jobright
  // (current) require a session; unauthenticated requests bounce to /login.
  if (
    (pathname.startsWith("/dashboard") || pathname.startsWith("/jobright")) &&
    !user
  ) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    return NextResponse.redirect(loginUrl);
  }

  // If accessing /login and already authenticated, send to /jobright.
  if (pathname === "/login" && user) {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = "/jobright";
    return NextResponse.redirect(homeUrl);
  }

  return supabaseResponse;
};
