import { type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { randomBytes } from 'crypto';
import { getAuthUser } from '@/lib/auth';
import { getAuthorizationUrl } from '@/lib/instagram';

const COOKIE_NAME = 'instagram_oauth';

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
    maxAge: 600, // 10 minutes
  });

  const authUrl = getAuthorizationUrl(state);

  return Response.redirect(authUrl);
}
