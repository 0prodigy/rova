import { type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { createServiceClient } from '@/lib/supabase';
import * as instagram from '@/lib/instagram';
import { buildUserInsights } from '@/lib/insights';

const COOKIE_NAME = 'instagram_oauth';

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');

  // Handle user denial or errors from Facebook
  if (error) {
    const errorDesc = url.searchParams.get('error_description') ?? 'Unknown error';
    console.error('[instagram/callback] OAuth error:', error, errorDesc);
    return Response.redirect(
      new URL(`/dashboard/accounts?error=${encodeURIComponent(errorDesc)}`, request.url),
    );
  }

  if (!code || !state) {
    return Response.redirect(
      new URL('/dashboard/accounts?error=missing_params', request.url),
    );
  }

  // Validate state from cookie
  const cookieStore = await cookies();
  const oauthCookie = cookieStore.get(COOKIE_NAME);

  if (!oauthCookie?.value) {
    return Response.redirect(
      new URL('/dashboard/accounts?error=missing_state', request.url),
    );
  }

  let oauthData: { state: string; userId: string };
  try {
    oauthData = JSON.parse(Buffer.from(oauthCookie.value, 'base64').toString());
  } catch {
    return Response.redirect(
      new URL('/dashboard/accounts?error=invalid_state', request.url),
    );
  }

  if (oauthData.state !== state) {
    return Response.redirect(
      new URL('/dashboard/accounts?error=state_mismatch', request.url),
    );
  }

  // Clear the OAuth cookie
  cookieStore.delete(COOKIE_NAME);

  try {
    // Exchange code for long-lived token
    const tokenData = await instagram.exchangeCodeForToken(code);

    // Try to find Instagram Business/Creator accounts via Facebook Pages
    let igAccountId = '';
    let username = '';

    try {
      const igAccounts = await instagram.getInstagramAccounts(tokenData.access_token);
      if (igAccounts.length > 0) {
        igAccountId = igAccounts[0].igAccountId;
        const profile = await instagram.getInstagramProfile(tokenData.access_token, igAccountId);
        username = profile.username;
      }
    } catch (igErr) {
      console.warn('[instagram/callback] IG Business discovery failed, continuing with personal account:', igErr);
    }

    // If no IG Business account, get the user's Facebook profile name as fallback
    if (!username) {
      try {
        const fbProfile = await (await fetch(
          `https://graph.facebook.com/v21.0/me?fields=name&access_token=${tokenData.access_token}`,
        )).json();
        username = fbProfile.name ?? 'Instagram User';
      } catch {
        username = 'Instagram User';
      }
    }

    const supabase = createServiceClient();

    // Check if this Instagram account is already connected for this user
    const { data: existing } = await supabase
      .from('social_accounts')
      .select('id')
      .eq('user_id', oauthData.userId)
      .eq('platform', 'instagram')
      .maybeSingle();

    const tokenExpiresAt = tokenData.expires_in
      ? new Date(Date.now() + tokenData.expires_in * 1000).toISOString()
      : new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();

    const accountData = {
      user_id: oauthData.userId,
      platform: 'instagram' as const,
      platform_username: username,
      access_token: tokenData.access_token,
      refresh_token: null,
      token_expires_at: tokenExpiresAt,
      connected_at: new Date().toISOString(),
      is_active: true,
    };

    let accountId: string;

    if (existing) {
      await supabase
        .from('social_accounts')
        .update(accountData)
        .eq('id', existing.id);
      accountId = existing.id;
    } else {
      const { data: inserted, error: insertError } = await supabase
        .from('social_accounts')
        .insert(accountData)
        .select('id')
        .single();

      if (insertError || !inserted) {
        throw new Error(`Failed to save Instagram account: ${insertError?.message}`);
      }
      accountId = inserted.id;
    }

    // Trigger insights job (fire and forget)
    buildUserInsights(
      accountId,
      oauthData.userId,
      'instagram',
      tokenData.access_token,
      igAccountId || username,
    ).catch((err) => {
      console.error('[instagram/callback] Insights job failed:', err);
    });

    return Response.redirect(
      new URL('/dashboard/accounts?connected=instagram', request.url),
    );
  } catch (err) {
    console.error('[instagram/callback] Error:', err);
    return Response.redirect(
      new URL(
        `/dashboard/accounts?error=${encodeURIComponent(err instanceof Error ? err.message : 'Unknown error')}`,
        request.url,
      ),
    );
  }
}
