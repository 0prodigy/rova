import { type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { createServiceClient } from '@/lib/supabase';
import * as linkedin from '@/lib/linkedin';
import { buildUserInsights } from '@/lib/insights';

const COOKIE_NAME = 'linkedin_oauth';

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');

  if (error) {
    const errorDesc = url.searchParams.get('error_description') ?? 'Unknown error';
    console.error('[linkedin/callback] OAuth error:', error, errorDesc);
    return Response.redirect(
      new URL(`/dashboard/accounts?error=${encodeURIComponent(errorDesc)}`, request.url),
    );
  }

  if (!code || !state) {
    return Response.redirect(
      new URL('/dashboard/accounts?error=missing_params', request.url),
    );
  }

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

  cookieStore.delete(COOKIE_NAME);

  try {
    const tokenData = await linkedin.exchangeCodeForToken(code);
    const profile = await linkedin.getProfile(tokenData.access_token);

    const username = profile.name || profile.email || 'LinkedIn User';

    const supabase = createServiceClient();

    // Check if already connected
    const { data: existing } = await supabase
      .from('social_accounts')
      .select('id')
      .eq('user_id', oauthData.userId)
      .eq('platform', 'linkedin')
      .maybeSingle();

    const tokenExpiresAt = new Date(
      Date.now() + tokenData.expires_in * 1000,
    ).toISOString();

    const accountData = {
      user_id: oauthData.userId,
      platform: 'linkedin' as const,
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
        throw new Error(`Failed to save LinkedIn account: ${insertError?.message}`);
      }
      accountId = inserted.id;
    }

    // Trigger insights (fire and forget)
    buildUserInsights(
      accountId,
      oauthData.userId,
      'linkedin',
      tokenData.access_token,
      profile.sub, // LinkedIn person URN sub
    ).catch((err) => {
      console.error('[linkedin/callback] Insights job failed:', err);
    });

    return Response.redirect(
      new URL('/dashboard/accounts?connected=linkedin', request.url),
    );
  } catch (err) {
    console.error('[linkedin/callback] Error:', err);
    return Response.redirect(
      new URL(
        `/dashboard/accounts?error=${encodeURIComponent(err instanceof Error ? err.message : 'Unknown error')}`,
        request.url,
      ),
    );
  }
}
