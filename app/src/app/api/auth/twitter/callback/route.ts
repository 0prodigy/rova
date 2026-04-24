import { type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { exchangeCodeForToken, getMe } from '@/lib/twitter';
import { createServiceClient } from '@/lib/supabase';
import { buildUserInsights } from '@/lib/insights';

const COOKIE_NAME = 'twitter_oauth';

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get('code');
  const returnedState = url.searchParams.get('state');
  const error = url.searchParams.get('error');

  // Handle Twitter returning an error (e.g. user denied)
  if (error) {
    return Response.redirect(
      new URL(`/dashboard/accounts?error=${encodeURIComponent(error)}`, url.origin),
    );
  }

  if (!code || !returnedState) {
    return Response.redirect(
      new URL('/dashboard/accounts?error=missing_params', url.origin),
    );
  }

  // Read OAuth cookie
  const cookieStore = await cookies();
  const oauthCookie = cookieStore.get(COOKIE_NAME);

  if (!oauthCookie) {
    return Response.redirect(
      new URL('/dashboard/accounts?error=missing_oauth_cookie', url.origin),
    );
  }

  let oauthData: { state: string; codeVerifier: string; userId: string };
  try {
    oauthData = JSON.parse(
      Buffer.from(oauthCookie.value, 'base64').toString('utf-8'),
    );
  } catch {
    return Response.redirect(
      new URL('/dashboard/accounts?error=invalid_oauth_cookie', url.origin),
    );
  }

  // Validate state
  if (returnedState !== oauthData.state) {
    return Response.redirect(
      new URL('/dashboard/accounts?error=state_mismatch', url.origin),
    );
  }

  try {
    // Exchange code for tokens
    const tokens = await exchangeCodeForToken(code, oauthData.codeVerifier);

    // Get Twitter user info
    const twitterUser = await getMe(tokens.access_token);

    const supabase = createServiceClient();

    // Upsert social_accounts row
    const tokenExpiresAt = new Date(
      Date.now() + tokens.expires_in * 1000,
    ).toISOString();

    const { data: account, error: dbError } = await supabase
      .from('social_accounts')
      .upsert(
        {
          user_id: oauthData.userId,
          platform: 'twitter',
          platform_username: twitterUser.username,
          access_token: tokens.access_token,
          refresh_token: tokens.refresh_token,
          token_expires_at: tokenExpiresAt,
          connected_at: new Date().toISOString(),
          is_active: true,
        },
        { onConflict: 'user_id,platform' },
      )
      .select('id')
      .single();

    if (dbError) {
      console.error('[twitter/callback] DB upsert error:', dbError);
      return Response.redirect(
        new URL('/dashboard/accounts?error=db_error', url.origin),
      );
    }

    // Clear the OAuth cookie
    cookieStore.delete(COOKIE_NAME);

    // Trigger insights job in the background (fire-and-forget)
    if (account?.id) {
      buildUserInsights(
        account.id,
        oauthData.userId,
        'twitter',
        twitterUser.username,
        tokens.access_token,
      ).catch((err) => {
        console.error('[twitter/callback] insights job failed:', err);
      });
    }

    return Response.redirect(
      new URL('/dashboard/accounts?connected=twitter', url.origin),
    );
  } catch (err) {
    console.error('[twitter/callback] OAuth exchange failed:', err);
    return Response.redirect(
      new URL('/dashboard/accounts?error=token_exchange_failed', url.origin),
    );
  }
}
