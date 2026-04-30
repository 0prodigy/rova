import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { createServiceClient } from "@/lib/supabase";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (!code) {
    return NextResponse.redirect(`${origin}/login?error=auth`);
  }

  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (error || !data.user) {
      console.error("Auth callback error:", error?.message);
      return NextResponse.redirect(`${origin}/login?error=auth`);
    }

    // Ensure profile exists
    const user = data.user;
    const serviceClient = createServiceClient();

    const { data: existingProfile } = await serviceClient
      .from("profiles")
      .select("id")
      .eq("id", user.id)
      .single();

    if (!existingProfile) {
      const metadata = user.user_metadata ?? {};
      await serviceClient.from("profiles").insert({
        id: user.id,
        full_name:
          metadata.full_name ?? metadata.name ?? null,
        avatar_url:
          metadata.avatar_url ?? metadata.picture ?? null,
        email: user.email ?? null,
      });
    }

    // Post-pivot (T-P0): /dashboard is the stale pre-pivot UI.
    // Route to /jobright (the actual product home), which itself
    // redirects to /jobright/onboarding when no resume is on file
    // and to /jobright/matches for returning users.
    return NextResponse.redirect(`${origin}/jobright`);
  } catch (err) {
    console.error("Auth callback unexpected error:", err);
    return NextResponse.redirect(`${origin}/login?error=auth`);
  }
}
