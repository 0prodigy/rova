import { type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { createHash, randomBytes } from 'crypto';
import { getAuthUser } from '@/lib/auth';
import { getAuthorizationUrl } from '@/lib/twitter';

/**
 * Generate a cryptographically random base64url string of the given byte length.
 * The resulting string length will be ~4/3 * byteLength (no padding).
 */
function generateBase64UrlRandom(byteLength: number): string {
  return randomBytes(byteLength)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Compute SHA-256 hash of input, returned as base64url (no padding).
 */
function sha256Base64Url(input: string): string {
  return createHash('sha256')
    .update(input)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

const COOKIE_NAME = 'twitter_oauth';

export async function GET(request: NextRequest) {
  // Authenticate the user
  const user = await getAuthUser(request);
  if (!user) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Generate PKCE values
  const state = generateBase64UrlRandom(32);
  const codeVerifier = generateBase64UrlRandom(32); // yields ~43 chars
  const codeChallenge = sha256Base64Url(codeVerifier);

  // Store OAuth state in an httpOnly cookie as JSON
  const oauthData = JSON.stringify({
    state,
    codeVerifier,
    userId: user.id,
  });

  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, Buffer.from(oauthData).toString('base64'), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 600, // 10 minutes
  });

  // Build Twitter authorization URL and redirect
  const authUrl = getAuthorizationUrl(state, codeChallenge);

  return Response.redirect(authUrl);
}
