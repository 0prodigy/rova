import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { createServiceClient } from "@/lib/supabase";
import { buildUserInsights } from "@/lib/insights";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const platform = searchParams.get("platform") ?? "facebook";

  if (!code) {
    return NextResponse.redirect(`${origin}/dashboard/accounts?error=no_code`);
  }

  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (error || !data.session) {
      console.error("Social callback error:", error?.message);
      return NextResponse.redirect(`${origin}/dashboard/accounts?error=auth`);
    }

    const session = data.session;
    const user = session.user;
    const providerToken = session.provider_token;
    const providerRefreshToken = session.provider_refresh_token;

    if (!providerToken) {
      console.error("No provider token received");
      return NextResponse.redirect(`${origin}/dashboard/accounts?error=no_token`);
    }

    // Determine the platform and username from the identity
    let resolvedPlatform = platform;
    let username = "";

    // Find the most recently linked identity
    const identities = user.identities ?? [];
    const linkedIdentity = identities.find(
      (i) => i.provider === "facebook" || i.provider === "google"
    );

    if (platform === "instagram" || platform === "facebook") {
      // For Facebook-based OAuth, fetch the Facebook profile to get name
      try {
        const fbRes = await fetch(
          `https://graph.facebook.com/v21.0/me?fields=id,name,email&access_token=${providerToken}`
        );
        if (fbRes.ok) {
          const fbData = await fbRes.json();
          username = fbData.name ?? fbData.email ?? linkedIdentity?.identity_data?.email ?? "";
        }
      } catch {
        username = linkedIdentity?.identity_data?.full_name ?? user.email ?? "";
      }

      // If connecting Instagram, try to find the IG business account
      if (platform === "instagram") {
        try {
          // Get pages
          const pagesRes = await fetch(
            `https://graph.facebook.com/v21.0/me/accounts?access_token=${providerToken}`
          );
          if (pagesRes.ok) {
            const pagesData = await pagesRes.json();
            const pages = pagesData.data ?? [];

            for (const page of pages) {
              const igRes = await fetch(
                `https://graph.facebook.com/v21.0/${page.id}?fields=instagram_business_account&access_token=${providerToken}`
              );
              if (igRes.ok) {
                const igData = await igRes.json();
                if (igData.instagram_business_account) {
                  const igProfileRes = await fetch(
                    `https://graph.facebook.com/v21.0/${igData.instagram_business_account.id}?fields=id,username,name&access_token=${providerToken}`
                  );
                  if (igProfileRes.ok) {
                    const igProfile = await igProfileRes.json();
                    username = igProfile.username ?? igProfile.name ?? username;
                    resolvedPlatform = "instagram";
                  }
                  break;
                }
              }
            }
          }

          // If no IG business account found, fall back to saving as facebook
          if (resolvedPlatform !== "instagram") {
            resolvedPlatform = "facebook";
          }
        } catch {
          // Fall back to facebook if IG discovery fails
          resolvedPlatform = "facebook";
        }
      }
    }

    // Save to social_accounts
    const serviceClient = createServiceClient();
    const { data: account, error: dbError } = await serviceClient
      .from("social_accounts")
      .upsert(
        {
          user_id: user.id,
          platform: resolvedPlatform,
          platform_username: username || user.email || "connected",
          access_token: providerToken,
          refresh_token: providerRefreshToken ?? null,
          is_active: true,
          insights_status: "pending",
        },
        { onConflict: "user_id,platform" }
      )
      .select("id")
      .single();

    if (dbError) {
      console.error("DB save error:", dbError.message);
      return NextResponse.redirect(`${origin}/dashboard/accounts?error=save`);
    }

    // Trigger insights job in background
    if (account) {
      buildUserInsights(
        account.id,
        user.id,
        resolvedPlatform,
        username,
        providerToken
      ).catch((err) => console.error("Insights job failed:", err));
    }

    return NextResponse.redirect(
      `${origin}/dashboard/accounts?connected=${resolvedPlatform}`
    );
  } catch (err) {
    console.error("Social callback unexpected error:", err);
    return NextResponse.redirect(`${origin}/dashboard/accounts?error=unknown`);
  }
}
