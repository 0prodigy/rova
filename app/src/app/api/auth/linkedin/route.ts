import { type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { randomBytes } from 'crypto';
import { getAuthUser } from '@/lib/auth';
import { getAuthorizationUrl } from '@/lib/linkedin';

const COOKIE_NAME = 'linkedin_oauth';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const state = randomBytes(32).toString('hex');

  const oauthData = JSON.stringify({
    state,
    userId: user.id,
  });

  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, Buffer.from(oauthData).toString('base64'), {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 600,
  });

  const authUrl = getAuthorizationUrl(state);
  return Response.redirect(authUrl);
}
