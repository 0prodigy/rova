import { type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { createServiceClient } from '@/lib/supabase';
import * as facebook from '@/lib/facebook';
import { buildUserInsights } from '@/lib/insights';

const COOKIE_NAME = 'facebook_oauth';

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');

  // Handle user denial or errors from Facebook
  if (error) {
    const errorDesc = url.searchParams.get('error_description') ?? 'Unknown error';
    console.error('[facebook/callback] OAuth error:', error, errorDesc);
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
    // Exchange code for short-lived token
    const shortLived = await facebook.exchangeCodeForToken(code);

    // Exchange for long-lived token (60 days)
    const longLived = await facebook.exchangeForLongLivedToken(shortLived.access_token);

    // Get Facebook profile
    const profile = await facebook.getFacebookProfile(longLived.access_token);

    const supabase = createServiceClient();

    // Check if this Facebook account is already connected
    const { data: existing } = await supabase
      .from('social_accounts')
      .select('id')
      .eq('user_id', oauthData.userId)
      .eq('platform', 'facebook')
      .eq('platform_username', profile.name)
      .maybeSingle();

    const tokenExpiresAt = longLived.expires_in
      ? new Date(Date.now() + longLived.expires_in * 1000).toISOString()
      : new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString(); // Default 60 days

    const accountData = {
      user_id: oauthData.userId,
      platform: 'facebook' as const,
      platform_username: profile.name,
      access_token: longLived.access_token,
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
        throw new Error(`Failed to save Facebook account: ${insertError?.message}`);
      }
      accountId = inserted.id;
    }

    // Trigger insights job (fire and forget)
    buildUserInsights(
      accountId,
      oauthData.userId,
      'facebook',
      longLived.access_token,
      profile.id,
    ).catch((err) => {
      console.error('[facebook/callback] Insights job failed:', err);
    });

    return Response.redirect(
      new URL('/dashboard/accounts?connected=facebook', request.url),
    );
  } catch (err) {
    console.error('[facebook/callback] Error:', err);
    return Response.redirect(
      new URL(
        `/dashboard/accounts?error=${encodeURIComponent(err instanceof Error ? err.message : 'Unknown error')}`,
        request.url,
      ),
    );
  }
}
